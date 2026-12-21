// Pega aquí la configuración web de tu proyecto de Firebase
// (Consola de Firebase → Configuración del proyecto → Tus apps → Web → firebaseConfig).
// Estos datos no son secretos: identifican el proyecto. La seguridad la ponen las reglas de Firestore y la API.
// Mientras firebase sea null, la web arranca en modo demo.
window.UESITA_CONFIG = {
  draftId: 'uesita',
  firebase: null,
  // firebase: {
  //   apiKey: '...',
  //   authDomain: '...firebaseapp.com',
  //   projectId: '...',
  //   storageBucket: '...',
  //   messagingSenderId: '...',
  //   appId: '...',
  // },
};
