import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import { getDatabase, ref, onValue, set, remove, query, orderByKey, limitToLast, onChildAdded, endAt, get } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";
import { createTemperatureChart, createPressureChart } from "./charts-definition.js";
import { createTemperatureGauge } from "./gauges-definition.js";

// Firebase configuration (sin cambios)
const firebaseConfig = {
  apiKey: "AIzaSyBQ73GnOApmZ7XBi5Mdj2RjOj0vzrxFU7k",
  authDomain: "domotica-foda.firebaseapp.com",
  databaseURL: "https://domotica-foda-default-rtdb.firebaseio.com",
  projectId: "domotica-foda",
  storageBucket: "domotica-foda.firebasestorage.app",
  messagingSenderId: "149996934675",
  appId: "1:149996934675:web:5bb32d55c9f21511be91e6",
  measurementId: "G-3NN0S855BK"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const database = getDatabase(app);

// Export auth for use in auth.js
export { auth };

// Utilidades (sin cambios)
const epochToJsDate = (epochTime) => new Date(epochTime * 1000);
const epochToDateTime = (epochTime) => {
  if (!epochTime) return 'N/A';
  const date = epochToJsDate(epochTime);
  return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
};
const formatReading = (value) => (typeof value === 'number' ? value.toFixed(2) : 'N/A');
const plotValues = (chart, timestamp, value) => {
  if (!timestamp || typeof value !== 'number') return;
  const x = epochToJsDate(timestamp).getTime();
  const y = Number(value);
  const shift = chart.series[0].data.length > 40;
  chart.series[0].addPoint([x, y], true, shift, true);
};

// Exponer setupUI para auth.js
const setupUI = (user) => {
  const signupForm = document.querySelector('#signup-form');
  console.log('setupUI called with user:', user ? user.email : null);
  if (user) {
    loginElement.style.display = 'none';
    if (signupForm) signupForm.style.display = 'none';
    contentElement.style.display = 'block';
    authBarElement.style.display = 'block';
    userDetailsElement.style.display = 'block';
    userDetailsElement.innerHTML = user.email;

    const uid = user.uid;
    const dbPath = `UsersData/${uid}/readings`;
    const chartPath = `UsersData/${uid}/charts/range`;

    // Database references
    const dbRef = ref(database, dbPath);
    const acControlRef = ref(database, `UsersData/${uid}/acControl`);
    const chartRef = ref(database, chartPath);

    // Listener to delete data when 55 readings are reached (sin cambios)
    onValue(dbRef, (snapshot) => {
      if (snapshot.numChildren() === 55) {
        remove(dbRef).then(() => {
          console.log('Deleted all readings as 55 were reached.');
        }).catch((error) => {
          console.error('Error deleting readings:', error);
        });
      }
    });

    // Initialize gauges (sin cambios)
    gaugeT = createTemperatureGauge();
    gaugeT.draw();

    // Charts (sin cambios funcionales)
    onValue(chartRef, (snapshot) => {
      const rawValue = snapshot.val();
      const chartRange = Number.isInteger(Number(rawValue)) && Number(rawValue) > 0 ? Number(rawValue) : 100;
      if (chartT) chartT.destroy();
      if (chartP) chartP.destroy();
      chartT = createTemperatureChart();
      chartP = createPressureChart();
      const readingsQuery = query(dbRef, orderByKey(), limitToLast(chartRange));
      onChildAdded(readingsQuery, (snapshot) => {
        const data = snapshot.val();
        if (data && typeof data === 'object') {
          const { temperature, pressure, timestamp } = data;
          plotValues(chartT, timestamp, temperature);
          plotValues(chartP, timestamp, pressure);
        }
      });
    });

    // DOM: elementos nuevos para aprendizaje
    const learnPowerOnBtn = document.getElementById('learn-poweron-btn');
    const learnPowerOffBtn = document.getElementById('learn-poweroff-btn');
    const learnTempUpBtn = document.getElementById('learn-tempup-btn');
    const learnTempDownBtn = document.getElementById('learn-tempdown-btn');
    const learnCancelBtn = document.getElementById('learn-cancel-btn');
    const learningModeStatusElement = document.getElementById('learning-mode-status');

    // Helper: escribir el modo de aprendizaje
    const setLearningMode = async (mode) => {
      try {
        await set(ref(database, `UsersData/${uid}/acControl/learningMode`), mode);
        console.log('Set learningMode =', mode);
      } catch (err) {
        console.error('Failed to set learningMode', err);
      }
    };

    // Click handlers: escriben el valor cuando se pulsa
    if (learnPowerOnBtn) learnPowerOnBtn.addEventListener('click', (e) => { e.preventDefault(); setLearningMode('powerOn'); });
    if (learnPowerOffBtn) learnPowerOffBtn.addEventListener('click', (e) => { e.preventDefault(); setLearningMode('powerOff'); });
    if (learnTempUpBtn) learnTempUpBtn.addEventListener('click', (e) => { e.preventDefault(); setLearningMode('tempUp'); });
    if (learnTempDownBtn) learnTempDownBtn.addEventListener('click', (e) => { e.preventDefault(); setLearningMode('tempDown'); });
    if (learnCancelBtn) learnCancelBtn.addEventListener('click', (e) => { e.preventDefault(); setLearningMode(''); });

    // Escuchar cambios en acControl para actualizar estado y learningMode UI
    onValue(acControlRef, (snapshot) => {
      const val = snapshot.val();
      if (!val) return;
      const { power, learningMode } = val;
      if (acPowerStatusElement) acPowerStatusElement.textContent = power ? 'ON' : 'OFF';
      if (acPowerBtn) acPowerBtn.textContent = power ? 'Turn OFF' : 'Turn ON';

      // actualizar UI del modo aprendizaje
      const lm = learningMode || '';
      learningModeStatusElement.textContent = lm === '' ? 'nada' : lm;
      const learningActive = lm !== '';

      // deshabilitar botones mientras el ESP está en modo aprendizaje
      [learnPowerOnBtn, learnPowerOffBtn, learnTempUpBtn, learnTempDownBtn].forEach(btn => {
        if (btn) btn.disabled = learningActive;
      });

      // Si está en modo aprendizaje mostramos un indicativo visual (opcional)
      if (learningActive) {
        learningModeStatusElement.style.color = '#d9534f';
      } else {
        learningModeStatusElement.style.color = '#333';
      }
    }, (err) => console.error('acControl onValue error', err));

    // Cards: mostrar última lectura (sin cambios lógicos, pero sin learning)
    const lastReadingQuery = query(dbRef, orderByKey(), limitToLast(1));
    onChildAdded(lastReadingQuery, (snapshot) => {
      const data = snapshot.val();
      if (data && typeof data === 'object') {
        const { temperature, pressure, timestamp } = data;
        tempElement.innerHTML = formatReading(temperature);
        presElement.innerHTML = formatReading(pressure);
        updateElement.innerHTML = epochToDateTime(timestamp);
      } else {
        tempElement.innerHTML = 'N/A';
        presElement.innerHTML = 'N/A';
        updateElement.innerHTML = 'N/A';
      }
    });

    // Gauges, delete, table, etc... (resto del código permanece igual)
    onChildAdded(lastReadingQuery, (snapshot) => {
      const data = snapshot.val();
      if (data && typeof data === 'object') {
        const { temperature, timestamp } = data;
        gaugeT.value = typeof temperature === 'number' ? temperature : 0;
        updateElement.innerHTML = epochToDateTime(timestamp);
      }
    });

    deleteButtonElement.addEventListener('click', (e) => {
      e.preventDefault();
      deleteModalElement.style.display = 'block';
    });

    deleteDataFormElement.addEventListener('submit', (e) => {
      e.preventDefault();
      remove(dbRef);
      deleteModalElement.style.display = 'none';
      tempElement.innerHTML = 'N/A';
      presElement.innerHTML = 'N/A';
      updateElement.innerHTML = 'N/A';
      gaugeT.value = 0;
    });

    // Tabla y demás (idéntico a antes)...
    let lastReadingTimestamp;
    const createTable = () => {
      const tableQuery = query(dbRef, orderByKey(), limitToLast(100));
      let firstRun = true;
      onChildAdded(tableQuery, (snapshot) => {
        const data = snapshot.val();
        if (data && typeof data === 'object') {
          const { temperature, pressure, timestamp } = data;
          const content = `
            <tr>
              <td>${epochToDateTime(timestamp)}</td>
              <td>${formatReading(temperature)}</td>
              <td>${formatReading(pressure)}</td>
            </tr>`;
          $('#tbody').prepend(content);
          if (firstRun && timestamp) {
            lastReadingTimestamp = timestamp;
            firstRun = false;
          }
        }
      });
    };

    const appendToTable = async () => {
      const tableQuery = query(dbRef, orderByKey(), limitToLast(100), endAt(String(lastReadingTimestamp)));
      const snapshot = await get(tableQuery);
      const dataList = [];
      snapshot.forEach((child) => {
        const data = child.val();
        if (data && typeof data === 'object') {
          dataList.push(data);
        }
      });
      if (dataList.length > 0) {
        lastReadingTimestamp = dataList[0].timestamp;
        const reversedList = dataList.reverse();
        reversedList.forEach((element, index) => {
          if (index === 0) return;
          const { temperature, pressure, timestamp } = element;
          const content = `
            <tr>
              <td>${epochToDateTime(timestamp)}</td>
              <td>${formatReading(temperature)}</td>
              <td>${formatReading(pressure)}</td>
            </tr>`;
          $('#tbody').append(content);
        });
      }
    };

    viewDataButtonElement.addEventListener('click', () => {
      tableContainerElement.style.display = 'block';
      viewDataButtonElement.style.display = 'none';
      hideDataButtonElement.style.display = 'inline-block';
      loadDataButtonElement.style.display = 'inline-block';
      createTable();
    });

    loadDataButtonElement.addEventListener('click', appendToTable);

    hideDataButtonElement.addEventListener('click', () => {
      tableContainerElement.style.display = 'none';
      viewDataButtonElement.style.display = 'inline-block';
      hideDataButtonElement.style.display = 'none';
      loadDataButtonElement.style.display = 'none';
    });

    get(chartRef).then((snapshot) => {
      if (!snapshot.exists()) {
        set(chartRef, 100);
        console.log('Initialized charts/range to 100');
      }
    });

    get(acControlRef).then((snapshot) => {
      if (!snapshot.exists()) {
        const initial = {
          power: false,
          tempUp: false,
          tempDown: false,
          lastUpdated: Math.floor(Date.now() / 1000),
          learningMode: ""
        };
        set(acControlRef, initial).then(() => console.log('Initialized acControl', initial)).catch((e) => console.error('Failed to init acControl', e));
      }
    }).catch((err) => console.error('Error reading acControl', err));
  } else {
    loginElement.style.display = 'block';
    if (signupForm) signupForm.style.display = 'none';
    contentElement.style.display = 'none';
    authBarElement.style.display = 'none';
  }
};

window.setupUI = setupUI;

// DOM elements (sin cambios, más el nuevo learningModeStatus)
const loginElement = document.querySelector('#login-form');
const contentElement = document.querySelector('#content-sign-in');
const userDetailsElement = document.querySelector('#user-details');
const authBarElement = document.querySelector('#authentication-bar');
const deleteButtonElement = document.getElementById('delete-button');
const deleteModalElement = document.getElementById('delete-modal');
const deleteDataFormElement = document.querySelector('#delete-data-form');
const viewDataButtonElement = document.getElementById('view-data-button');
const hideDataButtonElement = document.getElementById('hide-data-button');
const tableContainerElement = document.querySelector('#table-container');
const chartsRangeInputElement = document.getElementById('charts-range');
const loadDataButtonElement = document.getElementById('load-data');
const cardsCheckboxElement = document.querySelector('input[name=cards-checkbox]');
const gaugesCheckboxElement = document.querySelector('input[name=gauges-checkbox]');
const chartsCheckboxElement = document.querySelector('input[name=charts-checkbox]');
const cardsReadingsElement = document.querySelector('#cards-div');
const gaugesReadingsElement = document.querySelector('#gauges-div');
const chartsDivElement = document.querySelector('#charts-div');
const tempElement = document.getElementById('temp');
const presElement = document.getElementById('pres');
const updateElement = document.getElementById('lastUpdate');
// AC control DOM elements
const acPowerStatusElement = document.getElementById('ac-power-status');
const acPowerBtn = document.getElementById('ac-power-btn');
const acTempUpBtn = document.getElementById('ac-temp-up-btn');
const acTempDownBtn = document.getElementById('ac-temp-down-btn');

// Chart and Gauge variables
let chartT, chartP;
let gaugeT;

// Debug listener (sin cambios)
const debugListenForUser = (uid) => {
  try {
    const debugPath = `UsersData/${uid}/readings`;
    const debugRef = ref(database, debugPath);
    onValue(debugRef, (snapshot) => {
      console.log('[DB DEBUG] onValue for', debugPath, '=>', snapshot.exists() ? snapshot.val() : null);
    }, (error) => {
      console.error('[DB DEBUG] onValue error for', debugPath, error);
    });
  } catch (e) {
    console.error('[DB DEBUG] failed to attach debug listener', e);
  }
};

window.debugListenForUser = debugListenForUser;