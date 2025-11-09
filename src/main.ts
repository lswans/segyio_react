import './style.css'
import React from 'react'
import { createRoot } from 'react-dom/client'
import SeismicViewer from './SeismicViewer'

const mount = document.querySelector<HTMLDivElement>('#app')!
// ensure the element is blank before mounting the React app
mount.innerHTML = ''

// Mount the SeismicViewer component without JSX in this entry file
createRoot(mount).render(React.createElement(SeismicViewer))
