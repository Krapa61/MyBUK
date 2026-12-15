import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

const enableSelectWheelScrolling = () => {
  document.addEventListener('wheel', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement) || target.disabled || target.multiple) return;

    const options = Array.from(target.options).filter((option) => !option.disabled);
    if (options.length < 2) return;

    event.preventDefault();
    const currentIndex = options.findIndex((option) => option.value === target.value);
    const direction = event.deltaY > 0 ? 1 : event.deltaY < 0 ? -1 : 0;
    if (direction === 0) return;

    const nextIndex = Math.min(
      options.length - 1,
      Math.max(0, (currentIndex < 0 ? 0 : currentIndex) + direction),
    );
    const nextOption = options[nextIndex];
    if (!nextOption || nextOption.value === target.value) return;

    target.value = nextOption.value;
    target.dispatchEvent(new Event('input', { bubbles: true }));
    target.dispatchEvent(new Event('change', { bubbles: true }));
  }, { passive: false });
};

enableSelectWheelScrolling();

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}
