// First: in a plain browser it stands in for Tauri (dev only, see the file).
import './dev/bridge';
import '@fontsource-variable/inter';
import '@fontsource/jetbrains-mono/400.css';
import './styles/tailwind.css';
import './styles/tokens.css';
import './styles/markdown.css';
import './styles/global.css';

import { createRoot } from 'react-dom/client';

import { App } from './App';
import { connect } from './core/store';
import { applyTheme } from './lib/theme';

applyTheme();
void connect();
createRoot(document.getElementById('root')!).render(<App />);
