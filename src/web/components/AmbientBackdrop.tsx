/**
 * 前台顶部「精装手账 / 档案馆扉页」克制材质背景层。
 * 仅消费语义 CSS 变量，保持亮/暗双主题兼容，无硬编码色值。
 */
export function AmbientBackdrop() {
  return (
    <div
      aria-hidden="true"
      data-slot="ambient-backdrop"
      className="pointer-events-none absolute inset-x-0 top-0 h-[360px] sm:h-[460px] overflow-hidden -z-10 select-none"
      style={{
        maskImage:
          "linear-gradient(to bottom, black 0%, black 48%, transparent 100%)",
        WebkitMaskImage:
          "linear-gradient(to bottom, black 0%, black 48%, transparent 100%)",
      }}
    >
      {/* 1. 温润暖调顶光底染 */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 84% 74% at 50% -10%, var(--backdrop-warm-tint), transparent 78%)",
        }}
      />

      {/* 2. 细腻档案点阵纸纹（22px 间距） */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(circle, var(--backdrop-grid-color) 1.05px, transparent 1.05px)",
          backgroundSize: "22px 22px",
          backgroundPosition: "center top",
        }}
      />

      {/* 3. 预留自定义背景图层 */}
      <div
        className="absolute inset-0 bg-cover bg-top bg-no-repeat opacity-[0.14] dark:opacity-[0.12]"
        style={{
          backgroundImage: "var(--backdrop-custom-image)",
        }}
      />

      {/* 4. 右上角留白处单色线稿茶叶压纹水印 */}
      <div className="relative mx-auto h-full max-w-6xl">
        <svg
          viewBox="0 0 260 220"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="absolute -top-3 -right-6 sm:right-2 w-52 sm:w-72 h-auto opacity-75 sm:opacity-100"
          style={{ color: "var(--backdrop-watermark-color)" }}
        >
          {/* 主枝弧线 */}
          <path
            d="M244 14C202 36 164 68 128 118C104 152 88 182 76 212"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
          {/* 右上嫩芽 */}
          <path
            d="M198 44C206 24 224 14 240 16C236 34 220 48 198 44Z"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M198 44C212 36 224 28 234 21"
            stroke="currentColor"
            strokeWidth="1.15"
            strokeLinecap="round"
          />
          {/* 左侧大茶叶 */}
          <path
            d="M158 78C122 52 84 52 54 68C74 96 112 104 158 78Z"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M158 78C126 74 96 72 68 69"
            stroke="currentColor"
            strokeWidth="1.15"
            strokeLinecap="round"
          />
          <path
            d="M124 75C114 67 104 63 94 61"
            stroke="currentColor"
            strokeWidth="1.1"
            strokeLinecap="round"
          />
          <path
            d="M116 76C106 83 96 86 86 87"
            stroke="currentColor"
            strokeWidth="1.1"
            strokeLinecap="round"
          />
          {/* 右下侧茶叶 */}
          <path
            d="M134 110C166 104 198 116 218 140C188 152 154 142 134 110Z"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M134 110C160 120 184 128 206 136"
            stroke="currentColor"
            strokeWidth="1.15"
            strokeLinecap="round"
          />
          {/* 下方小嫩叶 */}
          <path
            d="M104 154C80 144 58 148 42 162C60 176 84 174 104 154Z"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M104 154C84 156 66 158 52 161"
            stroke="currentColor"
            strokeWidth="1.15"
            strokeLinecap="round"
          />
        </svg>
      </div>
    </div>
  );
}
