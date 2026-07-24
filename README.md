# PDF 转图片

一个纯浏览器本地运行的 PDF 逐页导出图片工具。文件不离开本机，渲染结果与浏览器环境无关。

## 功能

- 点击 / 拖拽导入 PDF，自动逐页生成缩略图预览
- 页面选择：点击缩略图、全选 / 清空 / 反选、页码范围语法(`1-3,5,8-10`)
- 导出设置:72 / 96 / 150 / 200 / 300 DPI,PNG(无损)/ JPG(带质量滑块)
- 单页直接下载图片，多页自动打包 ZIP，文件名按页码补零(如 `简历-p01.png`)

## 快速开始

```bash
npm install
npm run dev       # 开发预览
npm run build     # 生产构建 → dist/
npm run preview   # 预览生产构建
```

要求 Node.js 20+。

## 技术架构

| 层 | 技术 |
|---|---|
| 框架 | React 19 + TypeScript + Vite 7 |
| UI | Tailwind CSS 3 + shadcn/ui |
| **渲染引擎** | **PDFium WASM(`@hyzyla/pdfium`)** |
| 打包下载 | JSZip |

### 目录结构

```
├── src/
│   ├── lib/pdf.ts        # 渲染管线:加载文档、渲染画布、导出 Blob、缩略图
│   └── pages/Home.tsx    # 全部 UI 与交互:上传、选页、导出、ZIP 打包
├── public/pdfjs/         # (历史遗留)pdf.js 标准字体/CMap 资源
└── dist/                 # 生产构建产物(含 pdfium.wasm ~3.9MB)
```

### 渲染管线(pdf.ts)

```
File → Uint8Array → PDFiumLibrary.loadDocument()
                         ↓
             PDFiumDocument.getPage(i)
                         ↓
        page.render({ scale: DPI / 72 })      ← WASM 内完成字体/矢量/图像光栅化
                         ↓
        RGBA 字节流 → ImageData → canvas
                         ↓
        canvas.toBlob(png / jpeg) → 下载或入 ZIP
```

**为什么用 PDFium WASM 而不是 pdf.js:**
PDFium 是 Chrome 内置 PDF 查看器的引擎，以 WASM 形式在页面内运行，字体光栅化完全在 WASM 内部完成，不调用浏览器的任何字体加载机制。因此渲染结果只取决于 PDF 源文件，与浏览器内核、版本、webview 环境完全无关——这是排障后的最终架构决策(见下文)。

---

## 排障记录

### 1. Wingdings 符号被渲染为空心方框(⊠ 而非 ◇/●/✓)

**排查**:

- pypdf 分析:PDF 内 7 个字体全部为内嵌子集，不需要外部字体
- PyMuPDF 渲染参照图:符号完全正常 → 源文件无问题，锅在渲染器
- WebBridge 控制真实 Chrome 实测：本地 Chrome 中 pdf.js 两种模式都正常，只有用户预览环境(webview)失败 → 环境差异问题

**尝试**:pdf.js 的 `disableFontFace: true` + 补全标准字体/CMap/wasm 资源。本地通过，但用户环境依然失败。

**最终方案**:整体更换渲染引擎为 PDFium WASM，彻底绕开浏览器字体机制。✅

### 2. 修复代码迟迟不到达用户预览

**现象**:修复已本地验证，用户却反复导出旧结果(新附件与旧图 MD5 完全相同)。

**原因**:预览页面的 Vite HMR 状态陈旧，用户端一直运行旧代码。

**解决**:页面底部加版本标记，让"跑的是不是新代码"变成可观测事实。✅

### 3. 换 PDFium 后颜色反转(蓝→橙棕)

**原因**:`@hyzyla/pdfium` 渲染时默认设置 `FPDF_REVERSE_BYTE_ORDER` 标志，输出字节流**已经是 RGBA**;按 BGRA 惯例多做一次转换导致红蓝通道互换。

**解决**:删除多余转换，直接 `new ImageData(new Uint8ClampedArray(image.data), w, h)`。✅

### 陷阱：后台标签页节流导致的"假卡死"

排查中 pdf.js 渲染一度表现为"永久挂起、无日志"。最终发现是自动化打开的标签页在后台，Chrome 节流了 setTimeout,Promise 无法推进。CDP `Page.bringToFront` 置前台后渲染 98ms 完成。浏览器自动化诊断时，先排除环境干扰再怀疑代码。

---

## 验证方法论

可作为后续改动的回归基线:

1. **参照渲染**:PyMuPDF 渲染同页作为 ground truth
2. **区域裁剪对比**:符号区、颜色区分别裁剪对比，而非整页扫一眼
3. **哈希比对**:确认反馈附件是新产物还是旧文件(MD5)
4. **版本标记**:页面常量标记确认用户端代码版本
5. **真实浏览器实测**:WebBridge 控制 Chrome,`Page.bringToFront` 避免后台节流

## 后续可选项

- 内置回归测试样例，一键对比渲染结果
- 构建产物分包优化(pdfium.wasm 较大，可按需懒加载)
- 支持批量处理多个 PDF
