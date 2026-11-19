# =============================================================================
# local-rag-kb — 一键部署本地知识库（Windows PowerShell）
# -----------------------------------------------------------------------------
# 做什么：
#   1. 检测 Windows 环境
#   2. 安装 Ollama（本地模型运行时），无则自动安装
#   3. 拉取轻量 embedding 模型 nomic-embed-text（约 274MB）
#   4. 用 Docker 启动 AnythingLLM（网页 UI，浏览器访问 http://localhost:3001）
#   5. 打印下一步：配置模型 / 生成 API Key / 接入 MCP adapter
#
# 面向非技术用户：尽量全自动 + 中文提示；网络不畅时提示使用国内镜像。
# 用法： 右键 → 用 PowerShell 运行；或在 PowerShell 中执行 .\install.ps1
# =============================================================================

$ErrorActionPreference = "Stop"
$Host.UI.RawUI.ForegroundColor = "Cyan"
Write-Host "================================================================"
Write-Host "  local-rag-kb  本地知识库一键部署（Windows）"
Write-Host "================================================================"
$Host.UI.RawUI.ForegroundColor = "Gray"

# ---------- 1. 检测 Docker ----------
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Host "[WARN] 未检测到 Docker。" -ForegroundColor Yellow
    Write-Host "  → 请先安装 Docker Desktop：https://www.docker.com/products/docker-desktop/"
    Write-Host "    安装后启动 Docker Desktop，等待状态变为 Running，再重新运行本脚本。"
    Read-Host "按回车退出"
    exit 1
}
try {
    docker info *> $null
} catch {
    Write-Host "[WARN] Docker 已安装但未运行。" -ForegroundColor Yellow
    Write-Host "  → 请启动 Docker Desktop 并等待 Running 状态，再重新运行本脚本。"
    Read-Host "按回车退出"
    exit 1
}
Write-Host "[OK]   Docker 已就绪" -ForegroundColor Green

# ---------- 2. 安装 Ollama ----------
if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) {
    Write-Host "[INFO] 未检测到 Ollama，正在下载安装包..." -ForegroundColor Blue
    Write-Host "  → 从官网下载（约 200MB）。国内网络较慢时请手动下载：https://ollama.com/download"
    try {
        Invoke-WebRequest -Uri "https://ollama.com/download/OllamaSetup.exe" -OutFile "$env:TEMP\OllamaSetup.exe"
        Start-Process -FilePath "$env:TEMP\OllamaSetup.exe" -ArgumentList "/S" -Wait
    } catch {
        Write-Host "[FAIL] Ollama 自动安装失败。" -ForegroundColor Red
        Write-Host "  → 请手动安装：https://ollama.com/download ，安装后重新运行本脚本。"
        Read-Host "按回车退出"
        exit 1
    }
    # 安装后 ollama 命令在用户 PATH 中，重新加载环境
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
}
Write-Host "[OK]   Ollama 已就绪" -ForegroundColor Green

# ---------- 3. 启动 Ollama 服务 ----------
$ollamaRunning = $false
try {
    Invoke-RestMethod -Uri "http://localhost:11434/api/tags" -TimeoutSec 3 | Out-Null
    $ollamaRunning = $true
} catch { }
if (-not $ollamaRunning) {
    Write-Host "[INFO] 启动 Ollama 服务..." -ForegroundColor Blue
    Start-Process -FilePath "ollama" -ArgumentList "serve" -WindowStyle Hidden
    Start-Sleep -Seconds 5
}
try {
    Invoke-RestMethod -Uri "http://localhost:11434/api/tags" -TimeoutSec 5 | Out-Null
    Write-Host "[OK]   Ollama 服务已运行" -ForegroundColor Green
} catch {
    Write-Host "[WARN] 未能确认 Ollama 服务，请手动打开 Ollama 应用后再继续。" -ForegroundColor Yellow
}

# ---------- 4. 拉取 embedding 模型 ----------
Write-Host "[INFO] 拉取向量模型 nomic-embed-text（约 274MB，首次需要下载）..." -ForegroundColor Blue
& ollama pull nomic-embed-text
if ($LASTEXITCODE -eq 0) {
    Write-Host "[OK]   向量模型就绪" -ForegroundColor Green
} else {
    Write-Host "[WARN] 模型拉取失败（可能是网络问题）。" -ForegroundColor Yellow
    Write-Host "  → 可稍后手动执行：ollama pull nomic-embed-text"
}

# ---------- 5. 启动 AnythingLLM ----------
Write-Host "[INFO] 检查 AnythingLLM 容器..." -ForegroundColor Blue
$container = docker ps -a --filter "name=anythingllm" --format "{{.Names}}" 2>$null
if ($container -eq "anythingllm") {
    docker start anythingllm | Out-Null
    Write-Host "[OK]   AnythingLLM 已启动" -ForegroundColor Green
} else {
    Write-Host "[INFO] 拉取 AnythingLLM 镜像并启动（首次约几百 MB）..." -ForegroundColor Blue
    docker run -d `
        --name anythingllm `
        --restart unless-stopped `
        -p 3001:3001 `
        -v anythingllm-storage:/app/server/storage `
        -e STORAGE_DIR=/app/server/storage `
        mintplexlabs/anythingllm
    if ($LASTEXITCODE -eq 0) {
        Write-Host "[OK]   AnythingLLM 已启动" -ForegroundColor Green
    } else {
        Write-Host "[FAIL] AnythingLLM 启动失败。请检查 Docker 与网络（国内可配置 Docker 镜像加速）。" -ForegroundColor Red
        Read-Host "按回车退出"
        exit 1
    }
}

# ---------- 6. 完成提示 ----------
Write-Host ""
Write-Host "================================================================"
Write-Host "  ✅ 部署完成！接下来请打开浏览器："
Write-Host ""
Write-Host "      http://localhost:3001"
Write-Host ""
Write-Host "  首次使用（共 4 步）："
Write-Host "   1) 创建管理员账号"
Write-Host "   2) 设置 → LLM Provider："
Write-Host "        - 本地模型：选 Ollama → http://localhost:11434 → 选 qwen2.5:3b"
Write-Host "        - 云端模型：选 OpenAI/Anthropic → 填入你的 API Key"
Write-Host "   3) 设置 → Embedding：选 Ollama → nomic-embed-text"
Write-Host "   4) 新建工作区 → 上传你的文档（PDF/Word/Markdown…）→ 开始提问"
Write-Host ""
Write-Host "  想让 AI 编程助手（Claude Code / Cursor 等）也能检索知识库："
Write-Host "   生成 API Key（设置 → Developer API），再按 local-rag-kb 的"
Write-Host "   references/adapter-guide.md 配置 MCP 接入。"
Write-Host "================================================================"
Write-Host ""
Read-Host "按回车关闭窗口"
