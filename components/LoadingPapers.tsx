/** Mientras carga: unas hojas en blanco que respiran despacio. Sin barras ni giros. */
export function LoadingPapers() {
  return (
    <div className="flex flex-col gap-8" aria-busy="true" aria-live="polite" data-testid="loading">
      <span className="visually-hidden">Cargando tus noticas…</span>
      <div className="loading-paper h-10 w-2/3 max-w-sm rounded-md bg-ink/10" />
      <ul className="grid grid-cols-1 gap-7 min-[480px]:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
        {["mantequilla", "azul", "rosa"].map((c, i) => (
          <li key={c} style={{ rotate: `${[-1.2, 0.8, -0.4][i]}deg` }}>
            <div className={`paper p-postit paper-${c} loading-paper min-h-40 p-5`} style={{ animationDelay: `${i * 180}ms` }}>
              <div className="h-3 w-4/5 rounded bg-ink/10" />
              <div className="mt-3 h-3 w-3/5 rounded bg-ink/10" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
