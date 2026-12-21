// Pega aquí la configuración web de tu proyecto de Firebase
// (Consola de Firebase → Configuración del proyecto → Tus apps → Web → firebaseConfig).
// Estos datos no son secretos: identifican el proyecto. La seguridad la ponen las reglas de Firestore y la API.
// Con firebase a null, la web arranca en modo demo. Para ensayar sin tocar datos reales: añade ?demo a la URL.
window.UESITA_CONFIG = {
  draftId: 'uesita',
  firebase: {
    apiKey: 'AIzaSyCi7WDU0iYrguWwJ1IYAfzuPVa1oCl2Wg0',
    authDomain: 'uesita-draft.firebaseapp.com',
    projectId: 'uesita-draft',
    storageBucket: 'uesita-draft.firebasestorage.app',
    messagingSenderId: '1010113736472',
    appId: '1:1010113736472:web:1faf09423216d4116fb86d',
  },
};
