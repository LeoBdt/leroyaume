import { expect, it } from "vitest";
import { moveBetween } from "../src/web/moves";

const place = (path: string, at = 0, screens = "{}") => ({ path, at, screens });
const PROJECT = "/projets/00000000000000aa";

it("glisse vers un détail et revient dans l'autre sens, quel que soit le chemin pris", () => {
  expect(moveBetween(place("/projets"), place(PROJECT, 1))).toBe("forward");
  expect(moveBetween(place(PROJECT, 1), place("/projets"))).toBe("back");
  // La flèche du site ajoute une page à l'historique, le bouton du navigateur en retire une.
  expect(moveBetween(place(`${PROJECT}/equipe`, 1), place(PROJECT, 2))).toBe("back");
  expect(moveBetween(place("/projets", 2), place(PROJECT, 1))).toBe("forward");
});

it("suit l'historique entre deux détails et entre les étapes d'un même écran", () => {
  expect(moveBetween(place(`${PROJECT}/equipe`, 2), place("/membres/12", 3))).toBe("forward");
  expect(moveBetween(place("/membres/12", 3), place(`${PROJECT}/equipe`, 2))).toBe("back");
  const step = (at: number) => place("/projets/nouveau", at, `{"etape":"${at}"}`);
  expect(moveBetween(step(1), step(2))).toBe("forward");
  expect(moveBetween(step(3), step(1))).toBe("back");
});

it("fond entre les onglets principaux, dans les deux sens de l'historique", () => {
  expect(moveBetween(place("/projets"), place("/membres", 1))).toBe("fade");
  expect(moveBetween(place("/membres", 1), place("/projets"))).toBe("fade");
});

it("distingue un remplacement d'une redirection, et ne rejoue rien sur place", () => {
  expect(moveBetween(place("/projets/nouveau", 3), place(PROJECT, 3))).toBe("forward");
  expect(moveBetween(place(`${PROJECT}/reglages`, 3), place("/projets", 3))).toBe("back");
  expect(moveBetween(place("/"), place("/projets"))).toBeNull();
  expect(moveBetween(place("/projets", 1), place("/projets", 2))).toBeNull();
  // Un identifiant qui commence comme un autre n'est pas son détail.
  expect(moveBetween(place("/membres/1", 1), place("/membres/12", 0))).toBe("back");
});
