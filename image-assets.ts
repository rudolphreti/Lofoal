const images = import.meta.glob<string>(
  [
    './1a4a62cc-f6f3-4fad-b27c-0229b282b101.png',
    './5ea0771d-2f7f-4574-a89c-82a7d4339f16.png',
    './klassenfotoalbum/*.png',
  ],
  {
    eager: true,
    import: 'default',
    query: '?url&no-inline',
  },
);

export function imageAsset(file: string): string {
  const url = images[`./${file}`];
  if (!url) throw new Error(`Fehlende Vorlage: ${file}`);
  return url;
}
