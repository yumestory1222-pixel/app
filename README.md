# 구도 카메라

구도 가이드를 화면에 띄워 보면서 필터를 입혀 찍는 카메라 앱입니다.
설치 없이 휴대폰 브라우저에서 바로 쓸 수 있고, 홈 화면에 추가하면 앱처럼 동작하는 **PWA**로 만들었습니다.

## 기능

| 구분 | 내용 |
|---|---|
| 구도 가이드 | 3분할, 황금분할, 황금나선, 대각선, 삼각, 중앙, 수평선, 얼굴, 반신, 전신, 2인 |
| | 황금나선, 삼각, 수평선은 한 번 더 누르면 방향이 바뀜 · 노란 점은 피사체를 두면 좋은 위치 |
| 필터 (실시간) | 원본, 맑음, 따뜻, 피치, 크림, 필름, 시네마, 쿨, 빈티지, 흑백, 느와르 · 강도 조절 슬라이더 |
| | 필터 썸네일에 지금 카메라 화면이 그대로 보임 |
| 촬영 | 화면 비율(3:4 / 1:1 / 9:16), 타이머(3초/10초), 플래시(후면: 라이트, 전면: 화면 조명), 핀치 줌, 수평계 |
| 갤러리 | 앱 안에 저장(IndexedDB) · 공유 / 기기에 저장 / 삭제 |

필터는 WebGL 셰이더로 처리하므로 실제 저장되는 사진에도 미리보기와 똑같이 적용됩니다.

## 실행

카메라는 **HTTPS** 또는 `localhost`에서만 켜집니다.

```bash
npm start
```

PC에서 http://localhost:8080 으로 열어 확인할 수 있습니다.
휴대폰으로 테스트하려면 GitHub Pages, Netlify, Vercel 같은 곳에 이 폴더를 그대로 올려 HTTPS 주소로 접속하세요. (빌드 과정이 없습니다.)

## 파일 구성

```
index.html            화면 구조
style.css             디자인
js/app.js             카메라, 촬영, UI, 갤러리
js/filters.js         필터 프리셋 + WebGL 렌더러  ← 필터 추가/수정은 FILTERS 배열
js/guides.js          구도 가이드 그리기          ← 가이드 추가는 GUIDES 배열 + drawGuide의 case
js/store.js           사진 저장(IndexedDB)
sw.js                 오프라인 캐시
manifest.webmanifest  홈 화면 설치 정보
```

### 필터 만들기
`js/filters.js`의 `FILTERS`에 한 줄을 추가하면 됩니다.

```js
{ id: 'sunset', name: '노을', warmth: 0.8, saturation: 1.15, highlight: [0.08, 0.02, -0.04], vignette: 0.3 },
```

사용 가능한 값: `brightness`(밝기), `contrast`(대비), `saturation`(채도), `warmth`(색온도), `tint`(초록↔자주),
`fade`(물빠짐), `vignette`(비네팅), `grain`(필름 입자), `mono`(흑백), `shadow`/`highlight`(어두운/밝은 부분 색감 RGB)

## 사진 → 3D 영상 (`photo3d/`)

사진 한 장을 넣으면 AI가 깊이(가까운 곳/먼 곳)를 분석해서, 카메라가 입체적으로 움직이는 **5초짜리 MP4 영상**을 만들어 주는 무료 웹 도구입니다.
회원가입·서버·유료 API가 없고, 사진은 서버로 보내지 않고 **내 기기 브라우저 안에서만** 처리됩니다.

- 주소: https://yumestory1222-pixel.github.io/app/photo3d/ (기본 브랜치에 올리면 GitHub Pages에 자동 배포) · 로컬에서는 `npm start` 후 http://localhost:8080/photo3d/
- 움직임: 줌 인, 원형, 좌우, 상하, 돌리 줌(배경만 멀어지는 효과), 올라가며 줌 · 움직임 세기 / 입체감 조절
- 길이 3·5·8·10초, 비율 원본·9:16(릴스)·1:1·16:9, 화질 720p·1080p
- 결과는 H.264 MP4(30fps). 휴대폰에서는 "공유" 버튼으로 바로 인스타그램 등에 보낼 수 있습니다.

처음 한 번은 AI 모델(Depth Anything V2 Small, Apache-2.0, 약 25~50MB)을 받느라 시간이 걸리고, 그 뒤로는 브라우저에 저장된 모델을 씁니다.
인터넷이 안 되면 간단 모드(아래쪽이 가깝다고 가정)로 만들어집니다.

```
photo3d/index.html          화면
photo3d/app.js              사진 열기, 미리보기, 영상 만들기 흐름
photo3d/depth.js            AI 깊이 분석 (transformers.js, WebGPU → 안 되면 WASM)
photo3d/renderer.js         깊이로 3D 그물을 세우고 카메라를 움직여 그리는 WebGL  ← 움직임 추가는 MOTIONS + cameraAt
photo3d/export.js           WebCodecs + mp4-muxer로 MP4 만들기 (안 되면 MediaRecorder 녹화)
photo3d/vendor/mp4-muxer.mjs  MIT 라이선스
```

## 2D 도면·사진 → 3D CAD (`cad3d/`)

도면 이미지나 부품 사진을 올리면 윤곽을 읽어 **STEP(.stp)** · **IGES(.igs)** 솔리드 모델로 만들어 주는 무료 웹 도구입니다.
서버·회원가입·유료 API가 없고, 파일은 **내 기기 브라우저 안에서만** 처리됩니다.

- 주소: https://yumestory1222-pixel.github.io/app/cad3d/ (기본 브랜치에 올리면 GitHub Pages에 배포) · 로컬에서는 `npm start` 후 http://localhost:8080/cad3d/
- **돌출**: 위에서 본 모양(평면도) + 두께 → 판재, 브래킷, 가스켓, 플랜지. 동그란 구멍은 정확한 원(원통면)으로 만듭니다.
- **회전**: 옆에서 본 모양 → 축, 부싱, 풀리. 그림 가운데 선을 회전축으로 쓰고, 가운데 구멍 지름을 따로 넣을 수 있습니다.
- 크기는 기준 치수 하나(가로/세로 전체 길이 또는 축 길이)로 맞추고, 치수 반올림(0.1 / 0.5 / 1 mm)을 고를 수 있습니다.
- 편집 도구: 영역 선택(쓸 뷰만), 지우개(치수선·글자), 펜(끊긴 선 잇기), 되돌리기.
- 이미지 종류(선 도면 / 채워진 모양·사진)는 자동으로 판별합니다.
- STEP은 평면·원통·원뿔 면으로 된 솔리드(AP214)라 CAD에서 그대로 솔리드로 열립니다. IGES는 트림 NURBS 곡면 묶음이라 CAD에서 꿰매기(Knit/Sew)를 켜면 솔리드가 됩니다.
- 예시 버튼(브래킷 도면 / 플랜지 도면 / 축 실루엣)으로 바로 시험해 볼 수 있습니다.

한계: 그림 한 장으로 만들 수 있는 모양(돌출·회전)만 만듭니다. 여러 뷰를 조합한 복잡한 형상, 자유 곡면, 숨은선은 읽지 않습니다. PDF 도면은 화면을 캡처해 이미지로 올려 주세요.

```
cad3d/index.html     화면
cad3d/app.js         이미지 열기, 편집 도구, 분석 → 미리보기 → 받기 흐름
cad3d/pipeline.js    이미지 → 윤곽(mm) → 솔리드 (화면과 무관, 설정값 DEFAULTS)
cad3d/trace.js       이진화(Otsu), 선 도면 안/밖 판정, 윤곽 추적, 단순화, 원 인식
cad3d/model.js       돌출·회전 솔리드의 경계 표현(B-rep) 만들기
cad3d/step.js        B-rep → STEP AP214
cad3d/iges.js        B-rep → IGES 5.3 (144 트림 곡면 + 128/126 NURBS)
cad3d/preview.js     3D 미리보기 (three.js)
cad3d/samples.js     예시 그림
cad3d/vendor/three-bundle.min.js  three.js r187 + OrbitControls (MIT)
```

## 앱으로 설치

### 안드로이드 APK
`main` 또는 개발 브랜치에 올리면 GitHub Actions(`.github/workflows/android.yml`)가 APK를 빌드해 **Releases**에 올립니다.

- 최신 APK: https://github.com/yumestory1222-pixel/app/releases/latest/download/gudo-camera.apk
- 설치 앱에서는 "저장"을 누르면 기기 갤러리(GudoCamera 앨범)에 저장되고, "공유"는 안드로이드 공유 메뉴를 엽니다.
- `android-config/debug.keystore`는 업데이트 설치가 되도록 고정한 **테스트용 서명 키**입니다. 플레이 스토어에 올릴 때는 새 키를 만들어 GitHub Secrets에 넣고 release 빌드로 바꿔야 합니다.

### 홈 화면에 추가 (PWA)
웹 주소에 접속한 뒤 브라우저 메뉴에서 "홈 화면에 추가" 또는 "앱 설치"를 누르면 됩니다. 아이폰은 사파리 공유 버튼 → "홈 화면에 추가".

## 알려진 제한

- 웹(브라우저)에서는 사진을 휴대폰 갤러리에 직접 넣을 수 없어 "저장"은 다운로드 폴더로 갑니다. APK로 설치하면 갤러리에 저장됩니다.
- 줌은 디지털 줌입니다.
- 플래시(라이트)는 기기·브라우저가 지원할 때만 켜집니다. 지원하지 않으면 화면 조명으로 대신합니다.
