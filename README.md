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

## 베스트샷 (`bestshot/`)

휴대폰 동영상을 올리면 가장 잘 나온 장면을 골라 고화질 사진(JPG)으로 저장해 주는 페이지입니다.
동영상은 **여러 개를 한꺼번에** 올릴 수 있고, 모든 영상을 합쳐서 영상끼리도 구도·사람이 겹치지 않게 고릅니다 (결과에 몇 번째 영상인지 표시). 주소 뒤에 `/bestshot/`을 붙여 엽니다.

- 영상을 **2초씩 구간**으로 나눠, 구간마다 장면 몇 개(최대 8개)의 **선명도(흔들림), 노출, 대비, 움직임**을 재고 가장 잘 나온 한 장을 후보로 뽑습니다.
  선명도는 모습이 비슷한 장면끼리 비교해서, 같은 장면의 흔들린 버전은 빼고 선명한 버전만 남깁니다. 아주 어둡거나 하얗게 날아간 구간은 뺍니다.
- 구간 후보들 중에서 **구도와 사람이 겹치지 않게** 3/6/9/12/20장을 고릅니다.
  - 구도: 이미 고른 사진과 사실상 같은 구도면 고르지 않고, 다를수록 우선합니다.
  - 사람(인물 분석 켰을 때): 얼굴 특징으로 같은 사람인지 판별해 새로운 사람이 나오는 장면을 우선하고, 이미 나온 사람만 나오는 장면은 뒤로 미룹니다. 눈 감은 얼굴은 크게 감점, 웃는 얼굴은 가산합니다.
  - 겹치지 않는 장면이 모자라면 장 수를 줄이고, 같은 사람이 다시 나온 장이 있으면 결과 화면에 알려 줍니다.
  - 기준값은 `bestshot/bestshot.js` 맨 위 `CHUNK`(구간 길이), `NEAR_SAME`(구도), `SAME_PERSON`·`REPEAT_PENALTY`(사람)에서 바꿀 수 있습니다.
- 얼굴 인식은 [face-api](https://github.com/vladmandic/face-api)(`@vladmandic/face-api@1.7.14`)를 jsDelivr에서 받아 씁니다. 처음 한 번 약 9MB. 못 받으면 구도로만 고릅니다.
- 저장은 영상 원본 해상도. 휴대폰에서 "전체 저장"은 공유 시트를 열어 사진 앱에 한 번에 넣을 수 있습니다.
- "직접 고르기"로 원하는 순간을 프레임 단위로 골라 추가할 수 있습니다.
- 영상은 서버로 올라가지 않고 브라우저 안에서만 분석됩니다.
- 아이폰 HEVC(.mov) 영상은 사파리에서 열리지만, 일부 안드로이드 크롬에서는 열리지 않을 수 있습니다.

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
bestshot/             동영상 베스트샷 페이지 (index.html, bestshot.css, bestshot.js)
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
- 카메라(14): 줌 인, 줌 아웃, 줌 인·아웃, 원형, 좌우, 상하, 옆으로 이동, 호 그리기, 나선, 돌리 줌(배경만 멀어지는 효과), 올라가며 줌, 내려오며 줌, 회전 줌, 핸드헬드 · 움직임 세기 / 입체감 조절
- 효과(10, 묶음마다 하나씩 함께 쓰기 가능): 렌즈(아웃포커스, 초점 이동, 몽환 빛번짐) · 공기(안개, 빛 스캔) · 3D 입자(눈, 비, 꽃잎, 빛망울, 반딧불 — 주인공 뒤 입자는 가려짐)
- 색감(9): 원본, 시네마(레터박스), 필름, 선명, 노을, 새벽, 파스텔, 흑백, 레트로 · 🎲 랜덤 조합 버튼
- 길이 3·5·8·10초, 비율 원본·9:16(릴스)·1:1·16:9, 화질 720p·1080p
- 결과는 H.264 MP4(30fps). 휴대폰에서는 "공유" 버튼으로 바로 인스타그램 등에 보낼 수 있습니다.

처음 한 번은 AI 모델(Depth Anything V2 Small, Apache-2.0, 약 25~50MB)을 받느라 시간이 걸리고, 그 뒤로는 브라우저에 저장된 모델을 씁니다.
인터넷이 안 되면 간단 모드(아래쪽이 가깝다고 가정)로 만들어집니다.

```
photo3d/index.html          화면
photo3d/app.js              사진 열기, 미리보기, 영상 만들기 흐름
photo3d/depth.js            AI 깊이 분석 (transformers.js, WebGPU → 안 되면 WASM)
photo3d/renderer.js         깊이로 3D 그물을 세우고 카메라를 움직여 그리는 WebGL  ← 움직임은 MOTIONS + cameraAt, 효과는 EFFECTS/PARTICLES, 색감은 GRADES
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

## 제품 2D·3D 데이터 찾기 (`product3d/`)

제품 **이름**이나 **링크**를 적거나, **사진·파일**을 올리면 그 제품의 3D 모델, 2D 사진, 도면·벡터·아이콘을 한 화면(대시보드)에 모아 보여 주는 무료 웹 도구입니다. 회원가입·서버·API 키가 없습니다.

- 주소: https://yumestory1222-pixel.github.io/app/product3d/ (기본 브랜치에 올리면 배포) · 로컬: `npm start` 후 http://localhost:8080/product3d/
- 바로 검색하는 곳: Sketchfab(3D), Poly Haven(3D, CC0), Wikimedia Commons(STL 3D · 사진 · SVG 도면), Openverse(사진), Iconify(SVG 아이콘)
- 한국어 이름은 위키백과로 영어 제품명을 찾아 같이 검색합니다(예: 에어팟 → AirPods). 영어 이름은 직접 고칠 수 있어요.
- 링크: 쇼핑몰·제조사 상품 페이지 주소를 넣으면 페이지 제목에서 짧은 제품명과 모델 번호(예: MTJV3KH/A)를 뽑아 검색합니다. 페이지 제목은 공개 미리보기 서비스 Microlink(키 없이 하루 50회)에 링크 주소만 보내 받아 오고, 실패하면 주소 속 이름(예: IKEA `poang-armchair-…`)으로 찾습니다. Sketchfab 모델 주소는 바로 3D로 열고, STL·GLB·이미지 파일 주소는 사이트가 허용하면 파일처럼 엽니다.
- 사진: 바코드가 있으면 제품명을 읽고(Open Food Facts), 없으면 AI(ConvNeXt-Tiny, Apache-2.0, 약 28MB, 기기 안에서 실행)가 무엇인지 추정합니다. "Google 렌즈로 찾기"로 똑같은 제품을 찾을 수 있어요.
- 파일: GLB·glTF·STL·OBJ·PLY는 돌려 보며 크기(가로×세로×높이)를 재고 PNG(2D)로 저장 · TXT/CSV는 제품 목록으로 하나씩 검색 · 그 밖의 파일(PDF, STEP, DXF 등)은 파일 이름으로 검색
- 대시보드: 종류별 개수, 출처별 상태, 무료 라이선스·다운로드 가능 필터, ☆ 담기 → CSV 내보내기, API가 없는 사이트(GrabCAD, TraceParts, Thingiverse, Dimensions.com, Google Patents, 네이버 쇼핑 등) 바로가기
- 검색 결과의 라이선스는 출처가 알려 준 값입니다. 상업적으로 쓰기 전에 원본 페이지에서 꼭 확인하세요.

```
product3d/index.html   화면
product3d/app.js       검색 흐름, 대시보드, 업로드 처리, 담기/CSV
product3d/sources.js   검색 소스(API)와 바로가기 링크   ← 소스 추가는 SOURCES 배열
product3d/identify.js  사진 → 제품명 (바코드, AI 인식, 파일 이름)
product3d/link.js      링크 → 제품명 (주소 속 이름, 페이지 제목, 모델 번호)
product3d/viewer.js    3D 미리보기 (three.js)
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
