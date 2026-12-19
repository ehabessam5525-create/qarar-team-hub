// ===== QARAR team hub settings =====
// 1) Put each person's Google email below (the same emails go into firestore.rules).
// 2) Paste your Firebase web app settings into "firebase". Leave it as null to try the demo mode.
window.QARAR_CONFIG = {
  firebase: {
    apiKey: "AIzaSyAh5dbmLmRXLYfju3oZx6tLCzNOlBFGUkM",
    authDomain: "qarar-hub.firebaseapp.com",
    projectId: "qarar-hub",
    storageBucket: "qarar-hub.firebasestorage.app",
    messagingSenderId: "1060717253889",
    appId: "1:1060717253889:web:90453c8483ae8e08ad7700"
  },
  people: [
    { id: 'ehab',       name: 'Ehab Essam',          role: 'Team Leader',      color: '#7C3AED', email: 'ehabessam5525@gmail.com' },
    { id: 'jamila',     name: 'Jamila Sameh',        role: 'Project Reporter', color: '#0F766E', email: 'jalel77194@diycharm.com' },
    { id: 'sara',       name: 'Sara Mekhail',        role: 'Recorder',         color: '#B45309', email: 'neyipag595@diycharm.com' },
    { id: 'ahmed',      name: 'Ahmed Mohamed Wagih', role: 'Time Manager',     color: '#1D4ED8', email: 'xojehi3712@datingbomb.com' },
    { id: 'bevenoty',   name: 'Bevenoty Sameh',      role: 'Team Member',      color: '#BE185D', email: 'kinoja2374@diycharm.com' },
    { id: 'supervisor', name: 'Eng. Emad',           role: 'Supervisor',       color: '#1E293B', email: 'tacoy58771@datingbomb.com' }
  ]
};
