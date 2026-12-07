import './web/styles.css';
import { EvenMarkController } from './glasses/controller';
import { mountWebApp } from './web/app';

const root = document.querySelector<HTMLElement>('#app');
if (!root) {
  throw new Error('Missing #app root element');
}

const controller = new EvenMarkController();
mountWebApp(root, controller);
void controller.init();
