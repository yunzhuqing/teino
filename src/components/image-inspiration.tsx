import Image from "next/image";
import { ArrowUpRight, RefreshCw, Sparkle } from "lucide-react";
import { useState } from "react";
import styles from "./image-playground.module.css";

const examples = [
  {
    image: "stars", title: "星河入梦", edit: "星空背景",
    prompt: "雪山上空，一颗流星划过粉紫色的银河，远处山脊泛着微光，前景是深蓝色的松林剪影。长曝光风光摄影，静谧而梦幻。",
    change: "保留原图主体，将背景换成雪山上的璀璨银河，加入淡紫色星光和一颗划过天空的流星，让主体边缘自然融入夜色。",
  },
  {
    image: "fox", title: "林间来客", edit: "暖调特写",
    prompt: "一只赤狐站在薄雪上，微微侧头看向远方，金色阳光照亮蓬松的毛发，背景是虚化的蓝灰色森林。长焦镜头，浅景深，野生动物摄影。",
    change: "保留主体的外观，裁成近景特写。让温暖的侧光勾勒出细节，背景柔和虚化成蓝灰色，营造自然摄影的质感。",
  },
  {
    image: "tokyo", title: "东京暮色", edit: "日系胶片",
    prompt: "雨后的东京街头，红白相间的东京塔映在路面的水洼里，远处是粉橘色的晚霞和青蓝色天空。低机位广角，日系胶片色调。",
    change: "保留原图的构图与细节，将画面调成日系胶片风格，青蓝阴影搭配粉橘色高光，加入轻微的柔焦和细腻颗粒。",
  },
  {
    image: "ink", title: "流动色彩", edit: "水墨幻彩",
    prompt: "钴蓝、洋红和亮橙的墨水在深色水中缓缓交融，形成半透明的丝带与烟雾般的漩涡。微距摄影，定格瞬间，高饱和抽象艺术。",
    change: "保持原图主体的轮廓，用流动的彩墨重新诠释画面。钴蓝、洋红和橙色在深色背景里自然晕染，边缘像烟雾一样散开。",
  },
  {
    image: "flowers", title: "春日花田", edit: "春日花海",
    prompt: "从花丛间仰望明亮的蓝天，金黄色的花瓣在阳光下微微透亮，几朵白色小花点缀其间，清新的春日氛围，浅景深。",
    change: "保留原图主体，在周围增添随风摇曳的金色花朵和零星白色小花，轻微虚化前景，营造明媚通透的春日氛围。",
  },
  {
    image: "neon", title: "霓虹之夜", edit: "赛博霓虹",
    prompt: "午夜空无一人的城市街道，两侧建筑被蓝紫色霓虹灯照亮，潮湿的路面反射出粉色灯光。中心透视，电影感，赛博朋克风格。",
    change: "把画面变成赛博朋克夜景，保留主体和透视关系，用蓝紫色霓虹灯照亮环境，加入粉色反光和一层薄雾。",
  },
  {
    image: "road", title: "公路旅行", edit: "复古海报",
    prompt: "一辆复古黄色小巴沿着红岩峡谷间的公路驶向远方，头顶是明亮的蓝天与大片白云。复古旅行海报构图，暖色调，胶片颗粒。",
    change: "将原图变成复古旅行海报，简化为清晰的大色块，使用砖红、芥末黄和天空蓝，加入轻微的旧纸纹理，不要文字。",
  },
  {
    image: "falls", title: "冰岛秘境", edit: "北欧风光",
    prompt: "日落时分的冰岛，一道细长的瀑布从覆盖着翠绿苔藓的悬崖倾泻而下，河流蜿蜒穿过山谷，天边泛着淡粉色的光。广角风景摄影。",
    change: "保留主体，将背景换成冰岛翠绿的山谷与远处的瀑布，天空泛起粉色霞光，细薄的水雾自然环绕，呈现北欧风景摄影的质感。",
  },
];

export function StudioIntro() {
  return (
    <div className={styles.intro}>
      <div className={styles.fan} aria-hidden="true">
        {["lake", "cat", "cloud"].map((name) => (
          <Image key={name} src={`/studio/${name}.jpg`} alt="" width={96} height={96} unoptimized loading="eager" />
        ))}
        <Sparkle className={styles.star} fill="currentColor" />
        <Sparkle className={styles.star} fill="currentColor" />
        <Sparkle className={styles.star} fill="currentColor" />
      </div>
      <h2 className={styles.enter}>今天想<span>画点什么？</span></h2>
    </div>
  );
}

export function ImageInspiration({ editing, onChoose }: { editing: boolean; onChoose: (value: string) => void }) {
  const [offset, setOffset] = useState(0);
  return (
    <section className={styles.gallery}>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-base font-semibold">{editing ? "试试这些改法" : "灵感画廊"}</h2>
        <button type="button" onClick={() => setOffset((start) => (start + 4) % examples.length)} className={styles.shuffle}>
          <RefreshCw size={14} /> 换一批
        </button>
      </div>
      <div className={styles.cards}>
        {examples.slice(offset, offset + 4).map(({ image, title, edit, prompt, change }) => (
          <button type="button" key={image} className={styles.card} onClick={() => onChoose(editing ? change : prompt)}>
            <Image src={`/studio/${image}.jpg`} alt="" width={520} height={540} unoptimized />
            <span><span className="sr-only">使用提示词：</span>{editing ? edit : title}</span>
            <ArrowUpRight size={17} />
          </button>
        ))}
      </div>
    </section>
  );
}
