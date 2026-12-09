import React from 'react';import {createRoot} from 'react-dom/client';import App from './App';import './styles.css';import {applyTheme,getTheme} from './lib/theme';
applyTheme(getTheme());
createRoot(document.getElementById('root')).render(<App/>);

if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
