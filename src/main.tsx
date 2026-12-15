import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

let activeSelectMenu: HTMLDivElement | null = null;

const closeSelectMenu = () => {
  activeSelectMenu?.remove();
  activeSelectMenu = null;
};

const openSelectMenu = (select: HTMLSelectElement) => {
  closeSelectMenu();
  if (select.disabled || select.multiple) return;

  const rect = select.getBoundingClientRect();
  const menu = document.createElement('div');
  menu.className = 'mybuk-select-menu';
  menu.style.left = `${rect.left}px`;
  menu.style.top = `${rect.bottom + 4}px`;
  menu.style.width = `${Math.max(rect.width, 220)}px`;

  const options = Array.from(select.options).filter((option) => !option.disabled);
  options.forEach((option) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'mybuk-select-option';
    item.textContent = option.text;
    if (option.value === select.value) item.classList.add('active');

    item.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    item.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      select.value = option.value;
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
      closeSelectMenu();
      select.focus();
    });
    menu.appendChild(item);
  });

  document.body.appendChild(menu);
  activeSelectMenu = menu;
  menu.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
};

const enableScrollableSelectMenus = () => {
  document.addEventListener('pointerdown', (event) => {
    const target = event.target;
    if (target instanceof HTMLSelectElement) {
      event.preventDefault();
      openSelectMenu(target);
      return;
    }

    if (!(target instanceof Element) || !target.closest('.mybuk-select-menu')) {
      closeSelectMenu();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeSelectMenu();
  });

  document.addEventListener('wheel', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement) || target.disabled || target.multiple) return;

    if (activeSelectMenu) {
      event.preventDefault();
      activeSelectMenu.scrollTop += event.deltaY;
      return;
    }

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

enableScrollableSelectMenus();

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}
