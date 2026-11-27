// MAQUETTE : le clavier des chiffres d'un téléphone, dessiné pour la capture « clavier ouvert » (il couvre la moitié basse de
// l'écran, comme sur un iPhone). Rien ne se touche ; caché sur ordinateur.

const TOUCHES = [
  ["1", ""],
  ["2", "ABC"],
  ["3", "DEF"],
  ["4", "GHI"],
  ["5", "JKL"],
  ["6", "MNO"],
  ["7", "PQRS"],
  ["8", "TUV"],
  ["9", "WXYZ"],
  [".", ""],
  ["0", ""],
  ["⌫", ""],
];

export function Clavier() {
  return (
    <div aria-hidden className="fixed inset-x-0 bottom-0 z-40 bg-filet pt-1.5 pb-[calc(1.75rem+env(safe-area-inset-bottom))] lg:hidden">
      <p className="px-3 pb-1.5 text-right text-courant font-bold text-action-texte">Suivant</p>
      <div className="grid grid-cols-3 gap-1.5 px-1.5">
        {TOUCHES.map(([chiffre, lettres]) => (
          <span key={chiffre} className={`grid h-[52px] place-items-center rounded-[8px] ${chiffre === "." || chiffre === "⌫" ? "" : "bg-carte shadow-carte"}`}>
            <span className="text-center leading-none">
              <span className="block text-[24px] font-medium">{chiffre}</span>
              {lettres && <span className="block text-[14px] font-semibold tracking-[0.12em] text-encre-2">{lettres}</span>}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}
