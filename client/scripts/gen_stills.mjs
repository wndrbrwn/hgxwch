// WebGL을 못 쓰는 기기에서 대신 보이는 정지 화면(public/assets/vhs/stills)을 만든다.
// 게임이 그 자리에서 그리는 3D 장면(src/scenes)을 같은 카메라로 한 장씩 찍는다. 장면을 고치면 다시 돌린다.
// 실행: node scripts/gen_stills.mjs
import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { withStudio } from "./booth.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(process.argv[2] ?? resolve(root, "public/assets/vhs/stills"));
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  // 그림은 vite를 닫은 뒤에 쓴다 (public/ 감시가 닫히는 서버를 부른다)
  const shots = await withStudio(browser, root, (tab) =>
    tab.evaluate(async () => {
      const E = await import("/src/room3d/engine.ts");
      const { bakeAll } = await import("/src/room3d/bake.ts");
      const { loadPictures } = await import("/src/scenes/SceneCanvas.tsx");
      const { pcbang, SHOTS, LAPTOP_SHOTS } = await import("/src/scenes/pcbang.ts");
      const { nightEnd, NIGHT_ENDS } = await import("/src/scenes/nightEnd.ts");
      const { notebook, NOTEBOOKS, RULE_NOTE } = await import("/src/scenes/notebook.ts");
      const { hallway } = await import("/src/scenes/hallway.ts");
      const { TURN_MAX, TURN_PICTURES } = await import("/src/screens/Offline.tsx");
      const { TURN_STILL } = await import("/src/game/stills.ts");
      const font = new FontFace("NeoDunggeunmo", "url(/assets/fonts/neodgm.woff2)");
      document.fonts.add(await font.load());

      /** 장면을 짓고 그림자까지 구운 뒤 한 장 */
      const shoot = async (def) => {
        if (def.images) await loadPictures(def.images);
        const cv = document.createElement("canvas");
        const atlas = new E.Atlas();
        def.prepaint(atlas);
        const eng = E.createEngine(cv, atlas);
        const jobs = [];
        const frame = def.build((b) => eng.mesh(b), atlas, (parts, occluders, opts) => {
          const from = parts.map((x) => x.from);
          jobs.push(bakeAll([...from, ...occluders.filter((o) => !from.includes(o))], opts).then(() => parts.forEach((x) => eng.update(x.mesh, x.from))));
        });
        await Promise.all(jobs);
        eng.resize(640, 480);
        let f = frame(0, 0);
        for (let t = 1; t <= 30; t++) f = frame(t / 15, 1 / 15);
        eng.draw(f.scene, f.items);
        const url = cv.toDataURL("image/png");
        eng.dispose();
        return url;
      };

      const list = {};
      for (const [id, camera] of Object.entries(SHOTS)) {
        const laptop = LAPTOP_SHOTS[id];
        list[id] = pcbang({ laptop, camera: () => camera, turn: () => 0, off: () => (laptop === "midnight" ? 5 : 0), typed: () => 0 });
      }
      // 고개를 돌리는 네 장 (Offline.tsx TurnOnStill)
      for (let k = 1; k <= TURN_PICTURES; k++) list[`${TURN_STILL}_${k}`] = pcbang({ camera: () => SHOTS[TURN_STILL], turn: () => (k / TURN_PICTURES) * TURN_MAX, off: () => 0, typed: () => 0 });
      for (const [id, shot] of Object.entries(NIGHT_ENDS)) list[id] = nightEnd(shot, 27 + Number(id.slice(-1)));
      for (const id of [...Object.keys(NOTEBOOKS), RULE_NOTE]) list[id] = notebook(id, () => false);
      list.home_hallway = hallway();
      const done = {};
      for (const [id, def] of Object.entries(list)) done[id] = await shoot(def);
      return done;
    }),
  );
  for (const [id, url] of Object.entries(shots)) writeFileSync(resolve(out, `${id}.png`), Buffer.from(url.split(",")[1], "base64"));
  console.log(`${Object.keys(shots).length}장`);
} finally {
  await browser.close();
}
