export function ModuleNav({ current }: { current: 'diary' | 'album' }) {
  return (
    <nav className="module-nav" aria-label="Module">
      <a href="./" aria-current={current === 'diary' ? 'page' : undefined}>
        Peeper Reisetagebuch
      </a>
      <a href="./index-album.html" aria-current={current === 'album' ? 'page' : undefined}>
        Klassenfotoalbum
      </a>
    </nav>
  );
}
