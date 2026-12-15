// Fichiers importés comme texte brut par Vite (ex. le script PowerShell du pont Outlook).
declare module '*?raw' {
  const content: string
  export default content
}
