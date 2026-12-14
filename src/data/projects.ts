// トップの「頼めること」「作ったもの」と /projects のページの文言の置き場所。同じ文章を2か所に書かないため、ここだけに書く。
// 何を載せて何を載せないかは ~/Joifup/notes/document/054-joifup-site-as-card-landing-design.md の 2. と 4.。

export interface Link {
  href: string;
  label: string;
}

export interface WorkCard {
  slug: "automation" | "web";
  name: string;
  status: string;
  target: string;
  body: string;
  link: Link;
  // カードの上に出す、事業のサイトのトップページの画像
  image: { src: string; alt: string };
}

export interface Project {
  slug: "automation" | "web" | "blog" | "site" | "joifup" | "extensions";
  name: string;
  status: string;
  // 札の点を緑にするか（受付中・公開中）
  live: boolean;
  body: string;
  tech: readonly string[];
  link?: Link;
  items?: readonly string[];
  // トップの「作ったもの」の節にも出すか
  top: boolean;
}

const FDE: Link = { href: "https://fde.joifup.com", label: "fde.joifup.com" };
const WEB: Link = { href: "https://web.joifup.com", label: "web.joifup.com" };

// 本文は設計で決めた確定文で、事業のサイトとは同期しない（設計書 2.-3.）。
export const WORK: readonly WorkCard[] = [
  {
    slug: "automation",
    name: "業務の自動化",
    status: "受付中",
    target: "IT 担当がいない会社へ",
    body: "転記や集計など、決まった手順のくり返しを、自動で動く仕組みにして減らします。どの作業を減らせるかは、いまのやり方を伺ってから一緒に決めます。",
    link: FDE,
    image: { src: "/img/fde.webp", alt: "fde.joifup.com のトップページ" },
  },
  {
    slug: "web",
    name: "ホームページ制作と保守",
    status: "受付中",
    target: "サイトが無い・古いお店や会社へ",
    body: "所沢を拠点に、制作から公開後の更新と手直しまで、ひとりで受けています。作った本人が、公開したあとのご相談もそのまま受けます。",
    link: WEB,
    image: { src: "/img/web.webp", alt: "web.joifup.com のトップページ" },
  },
];

export const PROJECTS: readonly Project[] = [
  {
    slug: "automation",
    name: "業務の自動化",
    status: "受付中",
    live: true,
    body: "IT 担当がいない会社の事務作業を、仕組みで減らす個人の事業です。窓口のサイトも自分で作り、業種ごとのサンプルのページを載せています。",
    tech: ["Astro", "TypeScript", "Cloudflare Workers"],
    link: FDE,
    top: false,
  },
  {
    slug: "web",
    name: "ホームページ制作と保守",
    status: "受付中",
    live: true,
    body: "サイトが無い・古いお店や会社のホームページを作り、公開した後の更新と手直しまで受ける事業です。窓口のサイトと作例のページも自分で作っています。",
    tech: ["Astro", "TypeScript", "Cloudflare Workers"],
    link: WEB,
    top: false,
  },
  {
    slug: "blog",
    name: "Joifup Blog",
    status: "公開中",
    live: true,
    body: "Notion に書いた記事を、ビルドのときに取り込んで静的なページにするブログ。画像も取り込み時に保存して、Cloudflare Pages から配信しています。",
    tech: ["Next.js", "Notion API", "Cloudflare Pages", "Terraform"],
    link: { href: "https://blog.joifup.com", label: "blog.joifup.com" },
    top: true,
  },
  {
    slug: "site",
    name: "joifup.com",
    status: "公開中 · このサイト",
    live: true,
    body: "いま見ているこのサイトです。ターミナルの演出、遠近の格子と記号の背景、横に流れる展示、スクロールに合わせた切り替えまで、ライブラリを使わずに CSS と JavaScript で作っています。",
    tech: ["Astro", "TypeScript", "Cloudflare Workers", "Terraform"],
    top: true,
  },
  {
    slug: "joifup",
    name: "Joifup",
    status: "非公開 · 自分で毎日使っています",
    live: false,
    body: "タスクやメモ、調べたこと、作業の記録を、Markdown のファイルのまま管理するアプリ。ファイルが正本なので、AI のエージェントとも同じ記録を読み書きできます。",
    tech: ["Tauri", "Rust", "Next.js", "React", "TypeScript"],
    top: true,
  },
  {
    // 閉じた理由・売上・ストアへのリンクは載せない（設計書 4.）。
    slug: "extensions",
    name: "Chrome 拡張（7本）",
    status: "公開終了 · 2026年3〜11月",
    live: false,
    body: "ブラウザでの作業を楽にする Chrome 拡張を作り、15言語に対応させて Chrome ウェブストアで公開していました。",
    tech: ["WXT", "React", "TypeScript", "Tailwind CSS", "Polar"],
    items: ["Cloud Env Marker", "TabFlow", "SubWatch", "ClipStash", "SEO Page Optimizer", "StylePeek", "AI Data Extractor"],
    top: false,
  },
];
