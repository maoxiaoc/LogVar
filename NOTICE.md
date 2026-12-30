# LogVar notices

## Upstream project

The server implementation in this repository is based on and contains modifications to [`huangxd-/danmu_api`](https://github.com/huangxd-/danmu_api). The upstream project is distributed under the GNU Affero General Public License v3.0. The applicable license text is in [`LICENSE`](LICENSE). Changes made in this repository are part of the corresponding source for the modified server.

Logvar Android App is an independent, unofficial client application. The current release uses the upstream project's LogVar name and icon for project identification. It is not an official release of the upstream project.

## Design reference

The UI design was informed by [`lnkiai/m3e-canvas`](https://github.com/lnkiai/m3e-canvas). Its MIT license applies to that project; this repository does not claim ownership of its code or artwork.

## Direct server dependencies

The embedded server uses the following direct packages. Distributors of this application must preserve and provide the notices and license texts required by each dependency; attribution alone does not satisfy those obligations:

| Package | License |
| --- | --- |
| `@dan-uni/dan-any` | LGPL-3.0-or-later |
| `brotli` | MIT |
| `chokidar` | MIT |
| `dotenv` | BSD-2-Clause |
| `esbuild` | MIT |
| `https-proxy-agent` | MIT |
| `node-fetch` | MIT |
| `opencc-js` | MIT AND Apache-2.0 |
| `pako` | MIT AND Zlib |
| `redis` | MIT |

The lock files identify the exact versions used for a build. Transitive dependencies may carry additional notices; do not remove their license files when preparing a distributable build.

## Third-party services and data

The source adapters query third-party websites. Users are responsible for following the applicable platform rules and copyright requirements. Logvar is intended for personal learning and technical exchange; it does not grant permission to redistribute third-party content or operate a public content service.

## Android modifications

The Android adaptation adds a Compose UI, embedded Node runtime, foreground service lifecycle, source ordering and detection, and mobile cache/concurrency controls. These changes are maintained independently of the upstream project.

## Native runtime

The application bundles Node native libraries in app/libnode. Their exact upstream distribution, version, bundled third-party licenses and source/build provenance must be verified before public distribution. The license table above covers direct JavaScript packages only and is not a complete APK license audit.

## Rust Edition

The rust-edition branch adds an independent Android identity and a Rust processing
library with a transitional Node-API adapter. The original Forward and Rex modules
remain maintained on main. The Gradle build collects license files from the
Cargo.lock dependency graph in assets/RUST-NOTICES.txt. This test build retains
the original embedded Node runtime and the distribution caveat above.

## 分发说明

本项目独立维护，未获上游或视频平台官方背书。项目名和图标的使用不授予第三方商标或图标许可。分发时应保留适用的版权和许可文本、标注修改，并按 AGPL-3.0 提供对应源码。直接依赖表不能代替完整的传递依赖与原生运行时许可核查。第三方内容的使用和再分发仍需遵守相应法律与平台规则。
