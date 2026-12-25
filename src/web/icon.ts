import { ICON_SIZE } from "../core/project-rules";
import { repositoryIconUrl } from "./api";

/** Icône choisie, avant l'envoi. `null` : les initiales. */
export type IconChoice =
  { from: "repository"; repository: number; path: string } | { from: "file"; picture: HTMLCanvasElement };

/**
 * Redessine une image dans un carré. Ce qui part au site est une image neuve : ni code, ni données cachées de
 * l'original, comme le lieu d'une photo.
 */
function redraw(source: CanvasImageSource, width: number, height: number, fill: boolean): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = ICON_SIZE;
  canvas.height = ICON_SIZE;
  const scale = (fill ? Math.max : Math.min)(ICON_SIZE / width, ICON_SIZE / height);
  const [w, h] = [width * scale, height * scale];
  canvas.getContext("2d")?.drawImage(source, (ICON_SIZE - w) / 2, (ICON_SIZE - h) / 2, w, h);
  return canvas;
}

/** Une image de l'ordinateur ou du téléphone, recadrée au centre. */
export async function pictureOf(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Cette image ne peut pas être lue. Choisis un fichier PNG, JPEG ou WebP.");
  });
  const picture = redraw(bitmap, bitmap.width, bitmap.height, true);
  bitmap.close();
  return picture;
}

/** L'image à envoyer. */
export async function toPng(choice: IconChoice): Promise<Blob> {
  let picture: HTMLCanvasElement;
  if (choice.from === "file") picture = choice.picture;
  else {
    const image = new Image();
    image.src = repositoryIconUrl(choice.repository, choice.path);
    await image.decode().catch(() => {
      throw new Error("L'image du dépôt n'a pas pu être lue.");
    });
    // Un SVG sans dimensions se dessine à la taille demandée.
    picture = redraw(image, image.naturalWidth || ICON_SIZE, image.naturalHeight || ICON_SIZE, false);
  }
  const blob = await new Promise<Blob | null>((resolve) => picture.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("L'image n'a pas pu être préparée.");
  return blob;
}
