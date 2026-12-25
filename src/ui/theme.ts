// Light, dark, or as the device is set. Read before anything is drawn, so the app never flashes the wrong colours.
export type Theme = 'system' | 'light' | 'dark';
export const readTheme = () => (localStorage.getItem('theme') ?? 'system') as Theme;
export function applyTheme(theme: Theme) {
  localStorage.setItem('theme', theme);
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#191919' : '#ffffff');
}
