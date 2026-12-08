// Dev only: the issue page gallery's entry (see Gallery.tsx). Not in the app's bundle.
import '@fontsource-variable/inter';
import '@fontsource/jetbrains-mono/400.css';
import '@/styles/tailwind.css';
import '@/styles/tokens.css';
import '@/styles/markdown.css';
import '@/styles/global.css';

import { createRoot } from 'react-dom/client';

import { Gallery } from './Gallery';

const theme = new URLSearchParams(location.search).get('theme') === 'dark' ? 'dark' : 'light';
document.documentElement.dataset.theme = theme;
document.documentElement.style.colorScheme = theme;
createRoot(document.getElementById('root')!).render(<Gallery />);
