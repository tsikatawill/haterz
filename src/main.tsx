import { render } from 'preact';
import { boot, type Booted } from './boot/boot';
import { App } from './ui/App';
import './ui/styles.css';

document.documentElement.dataset.build = import.meta.env.VITE_BUILD_ID ?? 'dev';
const root = document.getElementById('app')!;
const show = (b: Booted) => render(<App boot={b} />, root);

void boot(show).then(show);
