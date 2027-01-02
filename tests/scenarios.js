// お金の計算まわりの確認テスト。変更したら必ず実行する:  node tests/scenarios.js
// 端末モード(Firebaseなし)でアプリを開き、よくある使い方を順に試して数字を確かめる。
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.KAKEIBO_FIREBASE = null;'); }
  const f = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});

const pad = n => String(n).padStart(2, '0');
const now = new Date();
const MK = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
const PMK = `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}`;
const yen = n => '¥' + n.toLocaleString('ja-JP');

let fails = 0, passes = 0;
function check(name, ok, detail = '') {
  if (ok) { passes++; console.log('  ✓', name); } else { fails++; console.log('  ✗', name, detail); }
}

// こち='0' 月2万・25日まで / みうちゃ='1' 月1万・10日まで。開始残高25万
function seed(extra = {}) {
  return {
    names: ['こち', 'みうちゃ'],
    accounts: [{ id: 'a', name: 'みずほ', targets: { 0: 20000, 1: 10000 }, dues: { 0: 25, 1: 10 }, start: 250000, created: `${PMK}-01`, ...(extra.acct || {}) }],
    deposits: extra.deposits || [], entries: extra.entries || [],
  };
}

async function open(browser, data) {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(d => { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('kakeibo.v1', d); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(data));
  await p.goto(`http://localhost:${server.address().port}/`); await p.waitForTimeout(600);
  p.errs = errs;
  p.state = () => p.evaluate(() => JSON.parse(localStorage.getItem('kakeibo.v1')));
  p.text = sel => p.textContent(sel).then(t => t.replace(/\s+/g, ' '));
  return p;
}

(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch();

  console.log('1. 何も入れていない月');
  let p = await open(browser, seed());
  check('今月入れた金額は¥0', (await p.text('#hero')).includes('¥0 この月に入れた金額'));
  check('あと¥30,000で満開', (await p.text('#hero')).includes(`あと ${yen(30000)} で満開`));
  check('残高は開始残高のまま', (await p.text('#hero')).includes(yen(250000)));
  await p.close();

  console.log('2. 「残りを入れた!」ボタン');
  p = await open(browser, seed());
  await p.click('[data-quick="a"][data-who="0"]'); await p.waitForTimeout(300);
  let d = (await p.state()).deposits[0];
  check('こちの予定の分として¥20,000', d && d.amount === 20000 && d.payer === '0' && d.kind === 'in' && !d.extra, JSON.stringify(d));
  check('こちは「できた」', (await p.text('#accts')).includes('1 / 2人 入金済み'));
  await p.close();

  console.log('3. 金額を変えて一部だけ入金');
  p = await open(browser, seed());
  await p.click('[data-part="a"][data-who="0"]'); await p.waitForTimeout(300);
  check('ダイアログは「予定の入金を記録」', (await p.text('#depTitle')) === '予定の入金を記録');
  check('残りの金額が入っている', (await p.inputValue('#depForm [name=amount]')) === '20000');
  await p.fill('#depForm [name=amount]', '8000'); await p.click('#depForm button[type=submit]'); await p.waitForTimeout(300);
  d = (await p.state()).deposits[0];
  check('予定の分(目標以外ではない)', d.amount === 8000 && !d.extra && d.payer === '0', JSON.stringify(d));
  check('こち ¥8,000 / ¥20,000', (await p.text('#accts')).includes(`この月 ${yen(8000)} / ${yen(20000)}`));
  check('残りボタンは¥12,000', (await p.text('#accts')).includes(`残り ${yen(12000)} を入れた!`));
  await p.close();

  console.log('4. 目標以外の入金');
  p = await open(browser, seed({ deposits: [{ id: 'p', created: 1, acct: 'a', kind: 'in', amount: 20000, date: `${MK}-02`, payer: '0' }] }));
  await p.click('#addDep'); await p.waitForTimeout(300);
  await p.fill('#depForm [name=amount]', '5000'); await p.click('#depForm button[type=submit]'); await p.waitForTimeout(300);
  d = (await p.state()).deposits.find(x => x.amount === 5000);
  check('目標以外として記録', d && d.extra === true, JSON.stringify(d));
  check('予定の進み具合は変わらない(こち ¥20,000 / ¥20,000)', (await p.text('#accts')).includes(`この月 ${yen(20000)} / ${yen(20000)}`));
  check('今月入れた金額は¥25,000', (await p.text('#hero')).includes(`${yen(25000)} この月に入れた金額`));
  check('ヒーローに目標以外の入金+¥5,000', (await p.text('#hero')).includes(`+${yen(5000)}`));
  await p.close();

  console.log('5. 引き出し');
  p = await open(browser, seed({ deposits: [{ id: 'p', created: 1, acct: 'a', kind: 'in', amount: 20000, date: `${MK}-02`, payer: '0' }] }));
  await p.click('#addDep'); await p.waitForTimeout(300);
  await p.click('#depForm .seg label:nth-child(2) span');
  check('ラベルは「引き出した人」', (await p.text('#whoPick .lbl')) === '引き出した人');
  await p.fill('#depForm [name=amount]', '15000'); await p.fill('#depForm [name=memo]', '旅行のため');
  await p.click('#depForm button[type=submit]'); await p.waitForTimeout(300);
  check('予定の進み具合は減らない(こち ✓)', (await p.text('#hero')).includes('こち ✓'));
  check('今月入れた金額は¥20,000のまま', (await p.text('#hero')).includes(`${yen(20000)} この月に入れた金額`));
  check('残高は¥255,000', (await p.text('#hero')).includes(yen(255000)));
  await p.click('#nav-spend'); await p.waitForTimeout(300);
  const sp = (await p.text('#tab-spend')).replace(/ /g, '');
  check('支出メモ: 収入¥20,000 支出¥15,000 収支¥5,000', sp.includes(`支出${yen(15000)}`) && sp.includes(`収入${yen(20000)}`) && sp.includes(`収支${yen(5000)}`), sp.slice(0, 80));
  check('支出メモにメモが出る', sp.includes('旅行のため'));
  await p.close();

  console.log('6. 引き出しを入金に修正');
  p = await open(browser, seed({ deposits: [{ id: 'w', created: 1, acct: 'a', kind: 'out', amount: 3000, date: `${MK}-02`, payer: '0', extra: false }] }));
  await p.click('[data-depid="w"]'); await p.waitForTimeout(300);
  await p.click('#depForm .seg label:first-child span'); await p.click('#depForm button[type=submit]'); await p.waitForTimeout(300);
  d = (await p.state()).deposits[0];
  check('目標以外の入金になる(予定の分にはならない)', d.kind === 'in' && d.extra === true, JSON.stringify(d));
  await p.close();

  console.log('7. 予定の分の金額を修正');
  p = await open(browser, seed({ deposits: [{ id: 'p', created: 1, acct: 'a', kind: 'in', amount: 20000, date: `${MK}-02`, payer: '0' }] }));
  await p.click('[data-depid="p"]'); await p.waitForTimeout(300);
  check('「予定の入金を修正」で入金/引き出しの切替は出ない', (await p.text('#depTitle')) === '予定の入金を修正' && await p.$eval('#depForm .seg', e => e.hidden));
  await p.fill('#depForm [name=amount]', '15000'); await p.click('#depForm button[type=submit]'); await p.waitForTimeout(300);
  d = (await p.state()).deposits[0];
  check('予定の分のまま金額だけ変わる', d.amount === 15000 && !d.extra, JSON.stringify(d));
  check('こち あと¥5,000', (await p.text('#hero')).includes(`こち あと${yen(5000)}`));
  await p.close();

  console.log('8. 予定を決める前の月は判定しない');
  p = await open(browser, seed({ acct: { since: { 1: MK } }, deposits: [{ id: 'p', created: 1, acct: 'a', kind: 'in', amount: 20000, date: `${PMK}-03`, payer: '0' }] }));
  await p.click('#prev'); await p.waitForTimeout(300);
  check('先月はこちだけで満開', (await p.text('#hero')).includes('満開!'), (await p.text('#hero')).slice(0, 120));
  await p.close();

  console.log('9. 予定を新しく決めると、その月を覚える');
  p = await open(browser, seed({ acct: { targets: { 0: 20000 }, dues: { 0: 25 } } }));
  await p.click('[data-plan="a"][data-who="1"]'); await p.waitForTimeout(300);
  await p.fill('#planForm [name=amount]', '10000'); await p.fill('#planForm [name=due]', '31'); await p.click('#planForm button[type=submit]'); await p.waitForTimeout(300);
  const a = (await p.state()).accounts[0];
  check('みうちゃの予定と開始月が保存される', a.targets[1] === 10000 && a.since && a.since[1] === MK, JSON.stringify(a));
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  check(`期限はその月の最終日(${Math.min(31, last)}日)で表示`, (await p.text('#accts')).includes(`${Math.min(31, last)}日まで`));
  await p.close();

  console.log('10. 月またぎ・ふたり分そろって満開');
  p = await open(browser, seed({ deposits: [
    { id: '1', created: 1, acct: 'a', kind: 'in', amount: 20000, date: `${PMK}-28`, payer: '0' },
    { id: '2', created: 2, acct: 'a', kind: 'in', amount: 20000, date: `${MK}-01`, payer: '0' },
    { id: '3', created: 3, acct: 'a', kind: 'in', amount: 10000, date: `${MK}-05`, payer: '1' }] }));
  check('今月はふたりとも入金で満開', (await p.text('#accts')).includes('ふたりとも入金できた'));
  check('今月入れた金額は¥30,000(先月分は入らない)', (await p.text('#hero')).includes(`${yen(30000)} この月に入れた金額`));
  check('残高は¥300,000', (await p.text('#hero')).includes(yen(300000)));
  await p.close();

  console.log('11. 支出メモの手入力');
  p = await open(browser, seed());
  await p.click('#nav-spend'); await p.waitForTimeout(200); await p.click('#addManual'); await p.waitForTimeout(300);
  await p.fill('#spForm [name=amount]', '5000'); await p.fill('#spForm [name=memo]', 'ご祝儀'); await p.click('#spForm button[type=submit]'); await p.waitForTimeout(300);
  const sp2 = (await p.text('#tab-spend')).replace(/ /g, '');
  check('手入力の支出が出て収支に入る', sp2.includes('ご祝儀') && sp2.includes('手入力') && sp2.includes(`収支-${yen(5000)}`), sp2.slice(0, 100));
  await p.close();

  console.log('12. 押し間違いをその場で取り消す');
  const UNDO = '#toast.show button';
  p = await open(browser, seed());
  const heroBefore = await p.text('#hero');
  await p.click('[data-quick="a"][data-who="0"]'); await p.waitForTimeout(3000);
  check('3秒たっても「取り消す」が出ている', await p.isVisible(UNDO));
  await p.click(UNDO); await p.waitForTimeout(400);
  check('入金の記録が消える', (await p.state()).deposits.length === 0);
  check('金額・残高・進み具合が元に戻る', (await p.text('#hero')) === heroBefore);
  check('「残りを入れた!」ボタンがまた出る', await p.isVisible('[data-quick="a"][data-who="0"]'));
  check('「取り消しました」と出る', (await p.text('#toast')) === '取り消しました');
  await p.close();

  p = await open(browser, seed({ deposits: [{ id: 'p', created: 1, acct: 'a', kind: 'in', amount: 20000, date: `${MK}-02`, payer: '0' }] }));
  await p.click('[data-quick="a"][data-who="1"]'); await p.waitForTimeout(400);
  check('目標達成のお祝いにも「取り消す」が出る', (await p.text('#toast')).includes('目標達成') && await p.isVisible(UNDO));
  const box = await p.$eval('#toast', e => { const b = e.getBoundingClientRect(); return [b.left, b.right, innerWidth]; });
  check('お祝い表示が画面からはみ出さない', box[0] >= 0 && box[1] <= box[2], box.join());
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await p.click(UNDO); await p.waitForTimeout(400);
  d = (await p.state()).deposits;
  check('押し間違えた分だけ消え、前の入金は残る', d.length === 1 && d[0].id === 'p', JSON.stringify(d));
  check('みうちゃは未入金に戻る', (await p.text('#accts')).includes('1 / 2人 入金済み'));

  await p.click('#addDep'); await p.waitForTimeout(300);
  await p.click('#depForm .seg label:nth-child(2) span'); await p.fill('#depForm [name=amount]', '3000');
  await p.click('#depForm button[type=submit]'); await p.waitForTimeout(400);
  check('引き出しで残高が¥267,000になる', (await p.text('#hero')).includes(yen(267000)));
  await p.click(UNDO); await p.waitForTimeout(400);
  check('引き出しも取り消せて残高が¥270,000に戻る', (await p.state()).deposits.length === 1 && (await p.text('#hero')).includes(yen(270000)));

  await p.click('[data-quick="a"][data-who="1"]'); await p.waitForTimeout(400);
  await p.click('[data-depid="p"]'); await p.waitForTimeout(300);
  await p.fill('#depForm [name=amount]', '15000'); await p.click('#depForm button[type=submit]'); await p.waitForTimeout(400);
  check('記録を修正したあとは「取り消す」が残らない', !(await p.$(UNDO)) && (await p.state()).deposits.length === 2);
  check('エラーが出ていない', p.errs.length === 0, p.errs.join());
  await p.close();

  console.log('13. 前に書いた記録を一覧の「削除」で消す');
  p = await open(browser, seed({
    deposits: [
      { id: 'old', created: 1, acct: 'a', kind: 'in', amount: 20000, date: `${PMK}-03`, payer: '0' },
      { id: 'w', created: 2, acct: 'a', kind: 'out', amount: 3000, date: `${PMK}-04`, payer: '1' }],
    entries: [{ id: 'e', created: 3, type: 'out', amount: 5000, date: `${PMK}-05`, memo: 'ご祝儀' }] }));
  await p.click('#prev'); await p.waitForTimeout(300);
  let msg = '';
  p.once('dialog', x => { msg = x.message(); x.dismiss(); });
  await p.click('[data-depid="old"] .row-del'); await p.waitForTimeout(300);
  check('消す前に金額を見せて確認する', msg.includes('入金') && msg.includes(yen(20000)), msg);
  check('やめると消えない(修正画面も開かない)', (await p.state()).deposits.length === 2 && !(await p.$('#depDlg[open]')));
  if (process.env.SHOT2) { await p.$eval('#depList', e => e.scrollIntoView({ block: 'center' })); await p.screenshot({ path: process.env.SHOT2 }); }
  p.on('dialog', x => x.accept());
  await p.click('[data-depid="old"] .row-del'); await p.waitForTimeout(300);
  check('先月の入金が消えて残高も戻る', (await p.state()).deposits.map(x => x.id).join() === 'w' && (await p.text('#hero')).includes(yen(247000)));
  await p.click('#nav-spend'); await p.waitForTimeout(300);
  await p.click('[data-id="e"] .row-del'); await p.waitForTimeout(300);
  check('支出メモの手入力も消せる', (await p.state()).entries.length === 0 && (await p.state()).deposits.length === 1);
  await p.click('[data-dep="w"] .row-del'); await p.waitForTimeout(300);
  check('支出メモから引き出しも消せて残高が¥250,000に戻る', (await p.state()).deposits.length === 0);
  await p.click('#nav-save'); await p.waitForTimeout(300);
  check('残高は開始残高', (await p.text('#hero')).includes(yen(250000)));
  check('エラーが出ていない', p.errs.length === 0, p.errs.join());
  await p.close();

  console.log('14. 期限なしの人がいても、ほかの人の期限で「遅れ」にしない');
  // こち=期限なし / みうちゃ=1日まで(入金済み)。5日に見ると、こちはまだ遅れではない
  const today5 = new Date(now.getFullYear(), now.getMonth(), 5, 10);
  p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await p.clock.setFixedTime(today5);
  await p.addInitScript(d => localStorage.setItem('kakeibo.v1', d), JSON.stringify(seed({
    acct: { dues: { 0: 0, 1: 1 }, due: 1 },
    deposits: [{ id: 'm', created: 1, acct: 'a', kind: 'in', amount: 10000, date: `${MK}-01`, payer: '1' }] })));
  await p.goto(`http://localhost:${server.address().port}/`); await p.waitForTimeout(600);
  const chip = await p.$eval('#accts .acct-top .chip', e => e.className + ' ' + e.textContent);
  check('口座の表示は「途中」(赤の遅れではない)', chip.includes('st-part') && chip.includes('1 / 2人'), chip);
  await p.close();

  console.log('15. 年のひまわり畑: 予定を決める前の月は判定しない');
  // 口座は1年以上前から。予定は今月から → 今年の今月より前の月は「咲かなかった」にしない
  p = await open(browser, seed({ acct: { created: `${now.getFullYear() - 1}-01-01`, since: { 0: MK, 1: MK } } }));
  const wilted = await p.$eval('#yearBox .months', e => (e.innerHTML.match(/#c9b48c/g) || []).length);
  check('今月より前の月に「咲かなかった」印が出ない', wilted === 0, String(wilted));
  await p.close();

  console.log('16. 予定の金額を変えても、過去の満開はそのまま');
  const bloomedPrev = [
    { id: 'q0', created: 1, acct: 'a', kind: 'in', amount: 20000, date: `${PMK}-10`, payer: '0' },
    { id: 'q1', created: 2, acct: 'a', kind: 'in', amount: 10000, date: `${PMK}-10`, payer: '1' }];
  p = await open(browser, seed({ acct: { since: { 0: PMK, 1: PMK } }, deposits: bloomedPrev }));
  await p.click('[data-plan="a"][data-who="0"]'); await p.waitForTimeout(300);
  check('予定の画面に「今月から」と出る', (await p.text('#planInfo')).includes(`${now.getMonth() + 1}月から`), await p.text('#planInfo'));
  await p.fill('#planForm [name=amount]', '30000'); await p.click('#planForm button[type=submit]'); await p.waitForTimeout(300);
  check('今月はこち ¥30,000 の予定になる', (await p.text('#hero')).includes(`あと ${yen(40000)} で満開`), await p.text('#hero'));
  await p.click('#prev'); await p.waitForTimeout(300);
  check('先月は前の金額(¥20,000)のまま満開', (await p.text('#hero')).includes('満開!') && (await p.text('#accts')).includes(`この月 ${yen(20000)} / ${yen(20000)}`), await p.text('#accts'));
  await p.click('#next'); await p.waitForTimeout(300);
  p.on('dialog', x => x.accept());
  await p.click('[data-plan="a"][data-who="1"]'); await p.waitForTimeout(300);
  await p.click('#planDel'); await p.waitForTimeout(300);
  check('今月みうちゃの予定をやめると、今月はこちだけ', (await p.text('#hero')).includes(`あと ${yen(30000)} で満開`), await p.text('#hero'));
  await p.click('#prev'); await p.waitForTimeout(300);
  check('やめても先月はふたりとも満開のまま', (await p.text('#accts')).includes('ふたりとも入金できた'), await p.text('#accts'));
  // 過去の月を見ながら変えると、その月から変わる(その前の月はそのまま)
  await p.click('[data-plan="a"][data-who="0"]'); await p.waitForTimeout(300);
  await p.fill('#planForm [name=amount]', '25000'); await p.click('#planForm button[type=submit]'); await p.waitForTimeout(300);
  const a16 = (await p.state()).accounts[0];
  check('先月からの予定として保存される', JSON.stringify(a16.plans[0].map(x => [x.from, x.amount])) === JSON.stringify([[PMK, 25000]]), JSON.stringify(a16.plans));
  check('先月は¥25,000の予定で判定し直す', (await p.text('#accts')).includes(`この月 ${yen(20000)} / ${yen(25000)}`), await p.text('#accts'));
  check('エラーが出ていない', p.errs.length === 0, p.errs.join());
  await p.close();

  await browser.close(); server.close();
  console.log(`\n${passes} 件OK / ${fails} 件NG`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
