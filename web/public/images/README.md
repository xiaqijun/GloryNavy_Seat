# Glory Navy website artwork

## Chapter scenery (2026-12-13)

The four original, AI-generated environments were encoded as 1672 × 941 WebP files. `gnv-pvp.webp` depicts an eclipse, `gnv-pve.webp` an orbital ruin, `gnv-industry.webp` an asteroid belt and `gnv-join.webp` a station at night. These illustrative backdrops are separate from the existing CCP ship renders. They make no claims about locations, holdings or specific battles.

## Recruitment preview (2026-12-13)

The preview reuses the original ship plates. The support panorama combines the pilot and supplies from `glory-navy-support.webp` with the Avatar against `home-space.webp`. The recruitment formation uses the Avatar and Machariel over the existing sunrise. The activity switcher retains the three original gallery images. No new assets are required.

## Recruitment homepage (2026-12-12)

The hero uses the lightning bolt and twelve stars from the existing Glory Navy corporation emblem. The geometry is defined in [emblem-projection.ts](../../src/modules/system/emblem-projection.ts). The 1200 × 630 social preview `glory-navy-hologram.png` shows the same emblem and orbital sunrise. The original logo remains the site icon and static fallback.

The history and activity sections use unchanged 1400 × 980 transparent PNGs from the [NetEase EVE ship gallery](https://evepc.163.com/spaceship/). Each link below points to the original file listed in its public catalogue. Rights remain with the original owners. These are static illustrations and do not imply ownership by the corporation.

- `home-machariel.png` [Machariel / 马克瑞级](https://nie.res.netease.com/r/pic/20200716/59e28b0f-5730-4a0d-9dc3-7b13905be247.png)
- `home-nyx.png` [Nyx / 夜神级](https://nie.res.netease.com/r/pic/20200716/8bd34f4d-3720-48d3-b99c-79b98c0201f6.png)
- `home-rorqual.png` [Rorqual / 长须鲸级](https://nie.res.netease.com/r/pic/20200716/7f4a0298-e257-491d-878c-612f9cc4a51e.png)

## Other orbital artwork (2026-12-12)

The original ImageGen illustrations preserve the original dimensions in WebP.

- `glory-navy-sunrise.webp` (1672 × 941) is the ship-free background of the hero and joining sections.
- `glory-navy-support.webp` (2172 × 724) provides the pilot and supplies on the outer two member support cards. The center card shows Nyx.

## Corporation logo

2026-10-20: the shared HTML entry also uses `glory-navy-logo.png` as the 128×128 PNG browser-tab icon across the site. The original image remains unchanged.

`glory-navy-logo.png` is the unmodified 128px logo from [CCP's image service](https://images.evetech.net/corporations/98530802/logo?size=128&tenant=tranquility), retrieved on 2026-09-14. ESI resolved and confirmed the Tranquility corporation as **Glory Navy**, ticker **G.N.V**, ID **98530802**. The login page displays this local copy at 48px; member navigation uses the complete image at 40px on desktop and mobile. Retain its original colors. It is separate from the generated artwork below.

## Decorative artwork

`login-cruiser.webp` is original AI-generated decorative concept art created with the built-in imagegen tool on 2026-09-14 for the GloryNavy login page. It depicts an imagined cruiser above a moon; it is not an official CCP asset, an in-game screenshot, or a representation of a particular EVE ship type.

The original composition was preserved when encoding the PNG as WebP (quality 85). Served dimensions: 1448 × 1086; approximately 137 KiB. The artwork contains no UI or text. Render it with empty alt text in the decorative area, keeping all login controls in HTML.

## Public corporation homepage (2026-09-23)

- `home-avatar.png`: unchanged 1400×980 transparent PNG, 226,273 bytes. Official historical NetEase EVE ship gallery [Avatar / 神使级](https://evepc.163.com/jczt/amdg/20200709/33139_891741.html); [original image](https://nie.res.netease.com/r/pic/20200716/e704099c-21e8-4861-8de8-c0fe4273829b.png). Identical to the local source reference. Copyright belongs to its original owners; this is not an AI-redrawn ship or proof of corporation assets. Chinese publication source does not change Tranquility integration.
- `home-space.webp`: generated with built-in image_gen on 2026-09-23; native 1672×941, 78,044 bytes, WebP conversion only. Sparse dark space and warm amber cloud on right, with no ship, planet, UI or text. Hero, close-up and recruitment footer reuse the same asset. Original: `C:/Users/xiaqi/.codex/generated_images/01a0ca37-7fb6-7e71-8fb8-1998871818f3/exec-4084f8bd-d701-4e0c-8553-10b98dbd3496.png`.
- Existing corporation logo reused unchanged. Homepage frontend controls and copy are live HTML.

## Recruitment artwork

`/images/glory-navy-formation.webp` is an original fleet formation concept illustration created for the Glory Navy recruitment homepage. Created with ImageGen, the scene shows a graphite-blue command ship and its escorts leaving an industrial dock toward the light on the right. The lower left is reserved for the HTML chapter heading. The 1536 × 1024 WebP was encoded at quality 86 and is 95,284 bytes.

<details>
<summary>ImageGen prompt</summary>

Create a new cinematic wide landscape 3:2 editorial illustration for the introduction page of the Chinese EVE Online player corporation Glory Navy. Original fictional spacecraft and structures. Show a fleet undocking together into open space: framed by a massive battered dark industrial orbital dock arch on the upper left, an imposing blocky command ship viewed from behind and a little below in the upper middle-right, flanked by two sharply readable smaller escort silhouettes, several tiny escorts receding toward a distant copper sunrise. Crisp hard-surface plating, pinprick station lights and restrained blue-white engine exhausts, an atmospheric sense of scale and calm disciplined departure, space documentary photography, realistic materials and strong silhouettes. A thin, off-axis warm sunrise near the right edge against blue-black space, no planets or moons dominating the frame. Keep the lower-left quarter relatively dark and calm for webpage title overlay. Main silhouettes visible on wider and mobile center crops. No lettering, no logos, no UI, no watermark, no explosions. The image should stand on its own as an original fleet departure, with an editorial palette of graphite, deep indigo and restrained amber.

</details>
