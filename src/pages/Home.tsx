import { useCallback, useEffect, useRef, useState } from 'react'
import type { PdfDoc } from '@/lib/pdf'
import JSZip from 'jszip'
import { baseName, loadPdf, renderPageToBlob, renderThumbnail } from '@/lib/pdf'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { Slider } from '@/components/ui/slider'

interface PageThumb {
  page: number
  url: string
}

function parseRange(text: string, max: number): Set<number> {
  const result = new Set<number>()
  for (const part of text.split(',')) {
    const seg = part.trim()
    if (!seg) continue
    const m = seg.match(/^(\d+)(?:\s*[-~]\s*(\d+))?$/)
    if (!m) continue
    const a = parseInt(m[1], 10)
    const b = m[2] ? parseInt(m[2], 10) : a
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) {
      if (i >= 1 && i <= max) result.add(i)
    }
  }
  return result
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export default function Home() {
  const [doc, setDoc] = useState<PdfDoc | null>(null)
  const [fileName, setFileName] = useState('')
  const [thumbs, setThumbs] = useState<PageThumb[]>([])
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [rangeText, setRangeText] = useState('')
  const [dpi, setDpi] = useState(150)
  const [format, setFormat] = useState<'png' | 'jpeg'>('png')
  const [quality, setQuality] = useState(0.92)
  const [dragging, setDragging] = useState(false)
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const docRef = useRef<PdfDoc | null>(null)
  const genRef = useRef(0)

  const openFile = useCallback(async (file: File) => {
    setError('')
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      setError('请选择 PDF 文件')
      return
    }
    const gen = ++genRef.current
    setLoading(true)
    setDoc(null)
    setThumbs([])
    setSelected(new Set())
    setRangeText('')
    try {
      const pdf = await loadPdf(file)
      docRef.current = pdf
      setFileName(file.name)
      setDoc(pdf)
      const numPages = pdf.getPageCount()
      const all = new Set<number>()
      for (let i = 1; i <= numPages; i++) all.add(i)
      setSelected(all)
      // 顺序渲染缩略图,避免一次性占用过多内存
      for (let i = 1; i <= numPages; i++) {
        if (genRef.current !== gen) return
        const page = pdf.getPage(i - 1)
        const url = await renderThumbnail(page)
        if (genRef.current !== gen) return
        setThumbs((prev) => [...prev, { page: i, url }])
      }
    } catch (e) {
      if (genRef.current === gen) setError(e instanceof Error ? e.message : 'PDF 加载失败')
    } finally {
      if (genRef.current === gen) setLoading(false)
    }
  }, [])

  useEffect(() => {
    return () => {
      genRef.current++
      docRef.current?.destroy()
    }
  }, [])

  const togglePage = (page: number) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(page)) next.delete(page)
      else next.add(page)
      return next
    })
  }

  const applyRange = () => {
    if (!doc) return
    const r = parseRange(rangeText, doc.getPageCount())
    if (r.size === 0) {
      setError('页码范围无效,示例:1-3,5,8-10')
      return
    }
    setError('')
    setSelected(r)
  }

  const exportPages = async () => {
    const pdf = docRef.current
    if (!pdf || selected.size === 0 || exporting) return
    setExporting(true)
    setProgress(0)
    setError('')
    try {
      const pages = [...selected].sort((a, b) => a - b)
      const scale = dpi / 72
      const ext = format === 'png' ? 'png' : 'jpg'
      const stem = baseName(fileName)
      const pad = String(pdf.getPageCount()).length

      if (pages.length === 1) {
        const page = pdf.getPage(pages[0] - 1)
        const blob = await renderPageToBlob(page, { scale, format, quality })
        downloadBlob(blob, `${stem}-p${String(pages[0]).padStart(pad, '0')}.${ext}`)
        setProgress(100)
      } else {
        const zip = new JSZip()
        const folder = zip.folder(stem)!
        for (let i = 0; i < pages.length; i++) {
          const page = pdf.getPage(pages[i] - 1)
          const blob = await renderPageToBlob(page, { scale, format, quality })
          folder.file(`${stem}-p${String(pages[i]).padStart(pad, '0')}.${ext}`, blob)
          setProgress(Math.round(((i + 1) / pages.length) * 90))
        }
        const zipBlob = await zip.generateAsync({ type: 'blob' })
        downloadBlob(zipBlob, `${stem}-images.zip`)
        setProgress(100)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '导出失败')
    } finally {
      setExporting(false)
    }
  }

  const pageCount = doc?.getPageCount() ?? 0

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-5xl px-4 py-10">
        <header className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight">PDF 转图片</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            纯浏览器本地处理,文件不上传服务器。选择 PDF 后将每页渲染为 PNG / JPG,支持单页下载或打包 ZIP。
          </p>
        </header>

        {/* 上传区 */}
        <div
          className={`flex min-h-40 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-8 text-center transition-colors ${
            dragging ? 'border-primary bg-accent' : 'border-border hover:border-primary/60'
          }`}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            const f = e.dataTransfer.files?.[0]
            if (f) void openFile(f)
          }}
        >
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void openFile(f)
              e.target.value = ''
            }}
          />
          <div className="text-lg font-medium">{loading ? '正在解析 PDF…' : '点击选择或拖拽 PDF 到此处'}</div>
          {fileName && !loading && (
            <div className="mt-1 text-sm text-muted-foreground">
              {fileName} · 共 {pageCount} 页
            </div>
          )}
        </div>

        {error && <div className="mt-4 rounded-md bg-destructive/10 px-4 py-2 text-sm text-destructive">{error}</div>}

        {doc && (
          <div className="mt-6 grid gap-6 lg:grid-cols-[280px_1fr]">
            {/* 设置面板 */}
            <Card className="h-fit">
              <CardHeader>
                <CardTitle className="text-base">导出设置</CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="space-y-2">
                  <Label>分辨率(DPI)</Label>
                  <Select value={String(dpi)} onValueChange={(v) => setDpi(Number(v))}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="72">72(屏幕)</SelectItem>
                      <SelectItem value="96">96</SelectItem>
                      <SelectItem value="150">150(推荐)</SelectItem>
                      <SelectItem value="200">200</SelectItem>
                      <SelectItem value="300">300(印刷)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>图片格式</Label>
                  <Select value={format} onValueChange={(v) => setFormat(v as 'png' | 'jpeg')}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="png">PNG(无损,较大)</SelectItem>
                      <SelectItem value="jpeg">JPG(更小)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {format === 'jpeg' && (
                  <div className="space-y-2">
                    <Label>JPG 质量:{Math.round(quality * 100)}%</Label>
                    <Slider
                      value={[quality * 100]}
                      min={50}
                      max={100}
                      step={1}
                      onValueChange={([v]) => setQuality(v / 100)}
                    />
                  </div>
                )}

                <div className="space-y-2">
                  <Label>页码范围</Label>
                  <div className="flex gap-2">
                    <Input
                      placeholder="如 1-3,5,8-10"
                      value={rangeText}
                      onChange={(e) => setRangeText(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && applyRange()}
                    />
                    <Button variant="secondary" onClick={applyRange}>
                      应用
                    </Button>
                  </div>
                </div>

                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setSelected(new Set(Array.from({ length: pageCount }, (_, i) => i + 1)))}
                  >
                    全选
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setSelected(new Set())}>
                    清空
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setSelected((prev) => {
                        const next = new Set<number>()
                        for (let i = 1; i <= pageCount; i++) if (!prev.has(i)) next.add(i)
                        return next
                      })
                    }
                  >
                    反选
                  </Button>
                </div>

                <Button className="w-full" disabled={selected.size === 0 || exporting} onClick={exportPages}>
                  {exporting
                    ? '导出中…'
                    : selected.size === 1
                      ? '下载该页图片'
                      : `导出 ${selected.size} 页为 ZIP`}
                </Button>

                {exporting && <Progress value={progress} />}
              </CardContent>
            </Card>

            {/* 页面网格 */}
            <div>
              <div className="mb-3 text-sm text-muted-foreground">
                已选 {selected.size} / {pageCount} 页(点击缩略图切换选中)
              </div>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
                {thumbs.map(({ page, url }) => {
                  const active = selected.has(page)
                  return (
                    <button
                      key={page}
                      onClick={() => togglePage(page)}
                      className={`group relative overflow-hidden rounded-lg border-2 bg-white p-1 transition-colors ${
                        active ? 'border-primary' : 'border-transparent hover:border-muted-foreground/40'
                      }`}
                    >
                      <img src={url} alt={`第 ${page} 页`} className="w-full rounded" loading="lazy" />
                      <div className="mt-1 flex items-center justify-between px-1 pb-0.5 text-xs text-muted-foreground">
                        <span>第 {page} 页</span>
                        <Checkbox checked={active} className="pointer-events-none" />
                      </div>
                    </button>
                  )
                })}
                {loading &&
                  Array.from({ length: Math.min(pageCount - thumbs.length, 8) }).map((_, i) => (
                    <div key={`sk-${i}`} className="aspect-[3/4] animate-pulse rounded-lg bg-muted" />
                  ))}
              </div>
            </div>
          </div>
        )}
      </div>
      <footer className="mt-10 text-center text-xs text-muted-foreground">
        渲染引擎 v3.1(PDFium · Chrome 同款引擎) · 纯本地处理
      </footer>
    </div>
  )
}
