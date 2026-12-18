import type { Profile } from "@/api/profile";
import { playerPicture, type PlayerPicture } from "@/game/playerPicture";
import { el } from "@/ui/dom";

/** The big picture: the photo when there is one to show, else the critter. */
export const pictureOf = (profile: Profile): PlayerPicture =>
  playerPicture(profile.userid, profile.pic, profile.photoVersion);

/**
 * The photo (or critter) in its frame, 112 px; CSS may draw it smaller. A
 * photo that will not load shows the critter instead.
 */
export const pictureFrame = (profile: Profile): HTMLElement => {
  const picture = pictureOf(profile);
  const frame = el("div", `profile__picture${picture.photo ? " profile__picture--photo" : ""}`);
  const image = el("img", "profile__image");
  image.src = picture.src;
  image.alt = picture.photo ? `${profile.username}'s photo` : "";
  image.decoding = "async";
  image.width = 112;
  image.height = 112;
  if (picture.photo) {
    image.addEventListener(
      "error",
      () => {
        image.src = picture.critter;
        frame.classList.remove("profile__picture--photo");
      },
      { once: true },
    );
  }
  frame.append(image);
  return frame;
};
