import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App as AntApp } from 'antd';
import App from './App';
import AdminTheme from './theme/AdminTheme';
import './styles/global.css';
import './styles/mobile-list.css';
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><AdminTheme><AntApp><BrowserRouter basename={import.meta.env.BASE_URL}><App /></BrowserRouter></AntApp></AdminTheme></React.StrictMode>,
);
