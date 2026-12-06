// Firebaseの設定(秘密情報ではありません。データはログインと firestore.rules で守られています)
window.KAKEIBO_FIREBASE = {
  apiKey: "AIzaSyCWoVBM_F-XTG-_WaUG0CXV97_yYgDB3Bs",
  authDomain: "kakeibo-3212d.firebaseapp.com",
  projectId: "kakeibo-3212d",
  storageBucket: "kakeibo-3212d.firebasestorage.app",
  messagingSenderId: "449152169430",
  appId: "1:449152169430:web:4b98ed6d3ebf7fac29a077"
};

// ログイン画面では、左の呼び名でも入れます(右はFirebaseに登録したメールの「@の前」)
window.KAKEIBO_LOGIN_NAMES = {
  "こち": "ko",
  "みうちゃ": "miu"
};
