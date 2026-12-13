export const schema = {
  up: "button",
  down: "button",
  left: "button",
  right: "button",
  confirm: "button",
  restart: "button",
};

export const starts = {
  up: ["ArrowUp", "KeyW", "PadUp"],
  down: ["ArrowDown", "KeyS", "PadDown"],
  left: ["ArrowLeft", "KeyA", "PadLeft"],
  right: ["ArrowRight", "KeyD", "PadRight"],
  confirm: ["Enter", "Space", "PadA"],
  restart: ["KeyR", "PadY"],
};

export const local = true;
