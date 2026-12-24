# WebMolViz

[English](README.md)

在浏览器里查看分子结构、轨道和振动，拖入文件即可。解析、计算和渲染都在你自己的电脑上进行，没有服务器，文件不会上传。

![咖啡因的 HOMO](docs/screenshot.png)

## 功能

- **文件**：XYZ、Gaussian（gjf、log、fchk）、ORCA（inp、out）、Molden、cube、CIF、PDB、MOL/SDF、MOL2、POSCAR、Turbomole coord
- **轨道**：从 Molden、fchk、cube 显示能量、能隙和等值面
- **样式**：一键样式、自定义样式、导入 Chemcraft 样式文件
- **图片**：透明背景 PNG（最宽 7200 像素）、JPG、WebP、SVG（SVG 不含轨道）
- **编辑**：加键、断键、改键级，测量键长、键角、二面角
- **其他**：振动、优化过程、晶胞、中英文界面
- **网站**：自动保存、分享链接、离线使用、文件更新后自动刷新（Chrome 和 Edge）

## 隐私

- 网站的安全策略只允许页面访问自己的网址。
- 打开的文件会自动保存在浏览器里，没有加密。点 ✕ 关闭文件即可删除。
- 分享链接里就是结构本身，拿到链接的人都能看到。

## 在本机运行

```bash
python3 web/build.py
```

```bash
python3 -m http.server 8000 --bind 127.0.0.1 --directory web/site
```

然后打开 http://localhost:8000 。单文件离线版运行 `python3 tools/offline.py`；Mac 应用运行 `cd mac && bash build.sh`。

## 更新

改动推送到 `main` 后，GitHub 会自动检查隐私信息、运行测试，通过后更新网站。更新记录见 [CHANGELOG.md](CHANGELOG.md)。
