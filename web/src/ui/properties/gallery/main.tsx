// Dev only: the gallery page's entry (see Gallery.tsx). Not in the app's bundle.
import '@fontsource-variable/inter';
import '@/styles/tailwind.css';
import '@/styles/tokens.css';
import '@/styles/global.css';

import { createRoot } from 'react-dom/client';

import { Gallery } from './Gallery';

const theme = new URLSearchParams(location.search).get('theme') === 'dark' ? 'dark' : 'light';
document.documentElement.dataset.theme = theme;
document.documentElement.style.colorScheme = theme;
createRoot(document.getElementById('root')!).render(<Gallery />);
