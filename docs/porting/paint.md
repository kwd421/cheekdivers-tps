# 들판 과슈와 강물

게임과 같은 원본에서 재질용 셰이더, 미술값, 지형 데이터 생성 함수와 대조용 장면을 만든다. 외부 엔진에서 먼저 보려면 묶음 안의 `index.html`을 연다. Godot에서는 같은 폴더의 `project.godot`을 연다. 실제 메시 위에서 걸어 보려면 `godot/field.tscn`을 실행한다. 값과 렌더러를 맞춰 비교하려면 `godot/paint.tscn`을 실행한다.

## 새 묶음 만들기

TPS 루트에서 Node 24와 개발 의존성을 사용한다. 출력 폴더는 비어 있어야 한다.

```sh
node tools/porting/export-paint.mjs --out ../paint-kit
node tools/porting/export-paint.mjs --native --out ../paint-native
```

기본 묶음은 GLSL ES 3.00과 GLSL 450, 공통 계산식, JSON, 텍스처와 두 검사기를 포함한다. `--native`는 PATH의 `glslang`, `spirv-opt`, `spirv-val`, `spirv-cross`를 호출해 메시용 SPIR-V, HLSL 5.0과 Metal 2.2 소스도 만든다. 내보내기가 SDK를 설치하거나 프로젝트를 공개하지 않는다. 실행 중인 게임은 이 파일들을 읽지 않는다.

## 어느 파일을 열어야 하나

| 목적 | 파일과 동작 |
|---|---|
| 빈 프로젝트에서 같은 식으로 그려 보기 | `index.html`을 WebGL 2 브라우저에서 연다. 상단에서 3D 들판·수면·재질표를 고르고 원본 크기로 PNG를 저장한다. 외부 서버나 게임의 자바스크립트가 필요 없다. |
| 별도 Metal 앱의 입력과 순서 확인 | `examples/metal.mjs`에서 표본을 만들고 `examples/Field.swift`에서 셰이더와 자원을 묶어 그린다. |
| 다른 드라이버의 결과와 비교 | Godot 프로젝트를 실행한다. `godot/render.gd`가 별도 RenderingDevice에 그린 뒤 CPU로 읽어 온다. 1~4는 낮, 여울, 석양, 직접 계산 순이고 Tab은 재질표다. |
| Godot의 실제 물·지면·풀·나무 메시로 움직여 보기 | `godot/field.tscn`을 열고 F6을 누른다. 1~4는 낮, 여울, 석양, 숲이다. 왼쪽 드래그로 둘러보고 WASD로 이동한다. Space로 시계를 멈추고 R로 반영과 물빛, G로 지형과 나무의 그림자를 전환한다. |
| 별도 렌더러에 붙이기 | `mesh/webgl`, `mesh/device`의 정점·프래그먼트 한 쌍을 고른다. `native`를 생성했으면 같은 이름의 변환본을 쓸 수 있다. `glsl`은 풀·수관을 포함한 조합용 함수다. |
| 미술값 변경 | 묶음의 `paint.js`에서 안료와 붓결을 바꾼 뒤 `rebuild.mjs`를 실행한다. `paint.json`의 `profile`은 컴파일에 사용한 값의 기록이다. |
| 계산식 수정 | `source/dist/js` 아래 원본 모듈과 `source/tools/porting/paint`의 조합 코드를 바꾼 뒤 다시 만든다. |
| 다른 지도로 교체 | `inputs.mjs`는 엔진에 의존하지 않는 지형 샘플링·반영 높이·구름·수면 시계 함수다. JS를 쓰지 않으면 아래 형식으로 같은 데이터를 만든다. |

## 내 지형으로 바꾸기

게임을 설치하지 않고 가로세로가 다른 지형에 강을 만들 수 있다. **묶음을 푼 폴더**에서 Node 24로 실행한다. 예제와 출력은 형제 폴더에 두며 기존 작업을 덮어쓰지 않는다.

```sh
node examples/bend.mjs --out ../bend
node ../bend/rebuild.mjs --out ../repeat
```

`../bend/index.html`의 낮, 여울과 석양, `../bend/godot/field.tscn`을 본다. 새 지도는 60×36m, 수면 Y=4.75m, 유속 −1.7m/s다. 물 가운데 섬과 나무 하나가 있고 강이 섬 양쪽으로 갈라진다. 섬 옆의 반영과 발밑 파문을 확인한다. 형상과 색이 맞으면 **새 폴더**의 `godot/`을 다른 프로젝트로 옮긴다. Swift·Metal, HLSL 예제까지 함께 만들 때는 첫 명령에 `--native`를 붙인다. 다시 생성할 때 이 옵션을 생략하면 원래 폴더의 네이티브 파일은 남고 새 출력에는 포함되지 않는다.

다른 강을 만들 때는 `examples/bend.mjs`를 같은 폴더에서 복사해 `buildRiver`에 넘기는 값과 함수를 바꾼다. 새 묶음에는 카메라와 지형 규격을 담은 `paint.json`, 격자 텍스처와 이를 포함한 `godot/land.tres`가 있다. `rebuild.mjs`로 미술값만 바꾸면 그 지형이 유지된다. **새로 작성한 생성 스크립트**는 사용하는 프로젝트에서 따로 보관한다.

| 입력 | 의미 |
|---|---|
| `columns`, `rows`, `cell` | X와 Z 방향의 칸 수 및 한 칸의 폭(m). 각각 2~1024칸, 간격은 양수다. 격자의 중심은 XZ 원점이다. 한 칸의 중심은 `((i + 0.5 - columns/2) × cell, (j + 0.5 - rows/2) × cell)`이다. 행 0의 Z가 가장 작다. |
| `height(x,z)` | 수면을 포함하지 않은 지면의 월드 Y(m). 지형 원점이 다른 프로젝트에서는 높이와 나무 위치, 다리, 메시, 카메라 및 접촉을 모두 같은 로컬 원점으로 옮겨 계산한다. 음수도 쓸 수 있다. |
| `level`, `width`, `depth`, `flow` | 수면의 월드 Y, 물결 UV의 기준 폭(m), 깊은 색에 도달할 수심(m), 유속(m/s). 물이 보이는 폭은 수면과 지면의 교차로 정한다. 예제의 양의 흐름은 −Z, 음의 흐름은 +Z다. |
| `mask(x,z,y)` | 그 자리의 바위·모래·마당·길 비중 네 개를 담은 배열. 0~1로 제한한다. 함수를 빼면 모두 0이다. |
| `shapes` | `groveShape`, `bridgeShape`로 만든 나무와 다리의 반영 형상. 지형 높이와 같은 단위다. 생략하면 둘 다 없다. |
| `views` | `noon`, `wade`, `sunset`에 `eye: [x,y,z]`와 `pitch`를 지정한다. 수면 위에서 −Z 방향을 보며 아래로 숙인 각도가 양수인 라디안이다. 필요할 때 `contacts`와 `wakes`에 아래 규격의 네 성분을 가진 행을 넣는다. 입력이 없으면 각각 비운다. `direct`는 낮의 같은 시점에서 두 중간 패스를 끈다. |

`source/tools/porting/paint/terrain.mjs`가 같은 `sampleShore`와 `profileBank`로 높이·반영·마스크를 만든다. 물의 색과 중간 계산식, 메시용 셰이더는 공유한다. `probeWaterY`는 카메라 광선으로 평면과 만나는 지점을 찾는 대조용 입력이다. 실제 메시에서는 수면 정점의 월드 높이를 사용한다. 미리보기는 평평한 수면 하나와 같은 방향의 UV를 쓴다. 굽이마다 흐름이 달라지는 강은 호스트가 강줄기를 따르는 UV를 정점별로 넘긴다. 예제의 나무와 잔풀 배치는 카메라 주변만 보여 준다.

## 다른 프로젝트로 복사하기

**Godot 4.8 Mobile 또는 Forward+**에서 다른 프로젝트의 `res://` 아래에 `godot/` 폴더 하나를 통째로 옮긴다. 폴더 이름과 상위 경로를 바꿔도 된다. 기존 프로젝트의 설정은 유지한다. `field.tscn`과 `paint.tscn` 두 장면, 모든 스크립트, 재질과 `land.tres`가 한 폴더 안에 있어야 한다. `land.tres`는 첫 준비 때만 풀어 쓰는 표본 지도·메시·텍스처와 중간 패스 원본이다. 별도의 파일 확장자 내보내기 규칙이 필요 없다.

새 장면에 붙일 때는 `materials.gd`로 재질을 한 번 만들고 `apply`로 시간대를 고른다. `tick`에는 시작부터 흐른 초를 넘긴다. `field.gd`의 `_channel`은 수면을 붙이는 예다. `river.gd`의 `attach`에 같은 정점·UV·인덱스를 넘긴 뒤 현재 원근 카메라를 갱신하고 매 프레임 `prepare`를 부른다. 세 번째 인수로 물이 보일 수 있는 월드 `AABB`를 넘기면 그 범위가 카메라 밖일 때 두 중간 패스를 모두 건너뛴다. 생략하면 전체 수면 정점을 감싼 범위를 사용한다. 경계에는 물가의 투명도 전환과 높이 텍스처의 선형 보간 폭을 포함한다. 카메라가 바뀌거나 직교 투영일 때, 반영을 끌 때는 이전 렌더 타깃을 읽지 않는다. 장면을 닫을 때 `close`로 GPU 자원을 반환한다. 기본 표본의 강은 Y=0인 한 평면이다. 새 표본은 자기가 설정한 월드 Y를 사용한다. 여러 강이 겹칠 때의 선별과 갱신은 대상 엔진의 가시성 처리에 연결한다.

- 재질의 `light()`는 그림자를 제공하는 `DirectionalLight3D` 한 개를 가정한다. 실제 태양을 `fogSunDir`과 맞추고 `incidentSun`, `skyIrradiance`, `bounceIrradiance`로 직사광과 위·아래 반구의 입사광을 준다. 조명이 여러 개면 주광원의 가시도만 골라 색을 계산한다. 기본 안개·색조와 자동 노출을 중복 적용하지 않는다. 픽셀 조명을 사용한다.
- 지면은 `COLOR.a`에 식생량, `COLOR.rgb`에 선형 색, `CUSTOM0`에 접촉과 길 자국을 담는다. 수면은 `UV`를 쓴다. 풀 한 포기는 위가 v=0인 세로 사각형이다. `trees.gd`에서 수관의 `UV2`, `CUSTOM0`, `CUSTOM1` 연결을 확인할 수 있다.
- `field.tscn`은 움직이는 예제다. `paint.tscn`의 검사기는 첫 실행에 정해진 여덟 장을 그리고 읽어 오므로 게임 루프에 넣지 않는다.

실제 플레이어를 연결하면 `tick`과 `prepare` 사이에 `set_water_motion`을 호출한다. 두 배열은 이번 프레임의 전체 접촉과 아직 살아 있는 파문이다. 빈 배열 두 개를 주면 모두 사라진다. 첫 성공부터 다음 `apply`까지 표본의 파문은 멈춘다. 한도를 넘기거나 유한하지 않은 값을 넘기면 `false`를 반환하고 앞의 입력을 유지한다.

```gdscript
# x와 z는 월드 좌표다. 발자국은 이동 중에도 발을 디딘 위치에 둔다.
var contacts := PackedVector4Array([Vector4(body.x, body.z, depth, float(moving))])
var wakes := PackedVector4Array([Vector4(foot.x, foot.z, age / lifetime, gait)])
paint.tick(elapsed)
paint.set_water_motion(contacts, wakes)
river.prepare(eye)
```

아래는 Godot 실행 파일이 `godot`으로 등록돼 있을 때의 예다. 실행 위치는 내보낸 폴더다. 두 출력 경로는 매번 새 경로를 사용한다. 이 검사는 GPU가 필요하며 `--headless`로 대체할 수 없다.

```sh
godot --path . --rendering-method mobile --rendering-driver metal -- --capture "$PWD/../replay-metal"
godot --path . --rendering-method mobile --rendering-driver vulkan res://godot/field.tscn -- --capture "$PWD/../field-vulkan"
```

## 같은 메시로 WebGL과 Metal 대조하기

`index.html`의 **3D 들판**과 `examples/Field.swift`에서 사용하는 정점과 카메라는 `examples/specimen.mjs`가 만든다. 이 안에서 월드 정점·로컬 정점·인스턴스 행렬을 구분한다. 바닥의 높이와 강의 깊이, 두 수종의 나무와 잎, 바위·풀·다리·하늘을 같은 위치에 두고 그린다. 각 장면은 표본 지도다. 게임의 적과 플레이어, 그림자 맵, 모서리 보정, HUD는 포함하지 않는다.

Apple Silicon Mac에서 `--native` 묶음과 Node 24, Xcode 및 Metal 도구를 사용한다. 묶음 안에서 아래처럼 실행한다. 새 폴더에 `noon.png`, `wade.png`, `sunset.png`, `direct.png`가 생긴다. 같은 시점의 **3D 들판**에서 **PNG 대조**로 연다.

```sh
node examples/metal.mjs --out ../field-metal
```

- 카메라의 near와 far는 0.05m와 311m다. WebGL의 NDC 깊이는 −1~1, Metal의 깊이는 0~1이다. Metal 예제는 투영의 Y 부호를 바꿔 중간 텍스처와 원시 자료의 v=0을 맞추고 출력 PNG에서만 행을 뒤집는다.
- `index.html`의 **수면**은 픽셀에서 시선을 쏘아 수평면과 강바닥을 검사한다. 대응하는 Godot 검사기는 `paint.tscn`이다. **재질표**도 이 검사기와 같은 입력이다.
- `field.tscn`은 Godot 자체 카메라·광원·그림자와 공간 재질로 움직이는 장면이다. 이쪽의 캡처는 같은 Godot 장면을 다른 드라이버나 수정 전후에 실행한 결과와 비교한다.

## 원본 게임 없이 색 바꾸기

폴더 최상단의 `paint.js`를 편집한다. `FIELD_PALETTE`는 #RRGGBB다. `MEADOW`와 `MEADOW_LIGHTING`은 풀·꽃·지면의 색과 빛, `WOODLAND`는 잎·나무껍질·돌·바람, `STREAM`은 여울과 깊은 물의 색·투명도·반영·거품·붓결을 맡는다. 배열 크기와 필드 이름을 유지한다. 비율·두께·주기처럼 수식에서 나눗셈에 쓰는 값은 양수로 유지하고 알파는 0~1 안에서 맞춘다. `CURRENT`와 `RIVER_PASSES`는 표본 자료와 맞물린 규격이므로 독립 재생성 때 바꿀 수 없다.

예를 들어 `STREAM.deep`에 `[.041, .100, .394]`를 지정하고 Node 24에서 다음 명령을 실행한다. 첫 줄은 웹과 Godot용이고 두 번째 줄은 앞에서 설명한 도구를 쓸 수 있을 때 Metal과 HLSL까지 만드는 경우다. 별도 npm 설치가 필요 없다.

```sh
node rebuild.mjs --out ../indigo
node rebuild.mjs --native --out ../indigo-native
```

나무와 돌의 빛 경계는 `source/dist/js/engine/render/actors/toon-tints.js`에서 `TOON_RAMP_ROWS.surface`를 바꾼다. 각 점은 위치, 선형 RGB 배율, 채도다. 위치는 0부터 1까지 오름차순이고 채도 1은 원색이다. `rebuild.mjs`가 이 행을 새 텍스처로 만들고 `profile.SURFACE_STOPS`에 원값을 기록한다.

하늘을 바꾸려면 `source/dist/js/engine/render/sky-paint.js`의 `PAPER`와 `SKY_WASH`를 편집한다. `PAPER`의 천정·지평선·석양은 #RRGGBB, `SKY_WASH`의 구름은 선형 RGB다. `source/tools/porting/paint/climate.mjs`가 카메라별 하늘의 값을 다시 계산한다. 원본 숫자를 되살릴 수 있게 편집 전에 묶음을 복사한다.

새 폴더의 `index.html`과 `godot/field.tscn`을 연다. 편집 전과 같은 시점을 골라 변화를 확인한다. 게임의 기본값까지 바꾸려면 TPS의 `dist/js/content/look/paint.js`를 수정해 빌드한다. 시간대와 하늘은 `dist/js/content/maps/mapgen/field-climate.js`와 `dist/js/engine/render/sky-paint.js`에서 정한다. `glsl`의 함수와 중간 셰이더는 재생성한 결과다.

### 수식과 엔진 어댑터의 경계

`source`는 실행에 필요한 원본 모듈만 모은 폴더다. `source/dist/js/content/look/paint.js`는 최상단의 `paint.js`를 가리킨다. 엔진 종속 코드, Three의 재질 처리, 게임의 초기화 없이 쓸 수 있다. 다른 언어에서 같은 셰이더를 조립할 때는 생성된 `glsl`과 `paint.json`도 함께 본다.

| 원본 모듈 | 담당하는 계산 |
|---|---|
| `source/dist/js/view/world/river-paint.js`와 `river-passes.js` | 수심, 붓결, 반사, 발의 파문, 구름과 물빛 합성, 가장자리 |
| 같은 폴더의 `river-profile.js`와 `source/dist/js/engine/render/water/shore-grid.js` | 수관·다리의 반사 높이, 물가 높이 격자 |
| 같은 월드 폴더의 `gouache.js`, `ground-wash.js`, `geometry/canopy-ink.js` | 풀밭, 붓자국, 수관과 나무, 바위, 길, 물밑 지면 |
| `source/dist/js/engine/render`의 `sky-paint.js`, `surface-light.js`, `cloud-noise.js` | 하늘·안개·노출, 채색과 광원, 구름 |
| `source/tools/porting/paint`의 `library.mjs`, `materials.mjs`, `plants.mjs` | 순수 함수와 각 입력을 연결하는 정점·프래그먼트 진입점 |
| 같은 폴더의 `spatial.mjs`, `programs.mjs`, `native.mjs` | Godot 공간 재질, WebGL과 Vulkan의 슬롯, SPIR-V·MSL·HLSL 변환 |

오프라인 생성기는 원본 모듈과 준비된 데이터로 셰이더·값·장면을 다시 묶는다. 원시 지형과 잎·붓결 텍스처의 픽셀, 나무 메시, 호스트 예제의 인터페이스는 보존한다. 지형의 규격이나 속성의 배치를 바꿀 때는 대응하는 데이터를 다시 만들고 호스트 코드를 맞춘다. `inputs.mjs`를 사용할 때는 `source`와 `paint.js`, `package.json`도 함께 둔다.

## PNG로 차이 찾기

1. `index.html`에서 장면을 고른다. 재생 중에는 12초까지 진행한다. 손잡이를 끌면 그 시각에서 멈춘다. **기준 시점**은 장면마다 지정된 시각으로 되돌린다. `paint.json`의 `frames` 아래 `probeSeconds`가 기준 시각이다.
2. 그림을 저장해 두거나 다른 장치에서 `--capture`로 같은 장면을 그린다. `noon-field.png` 같은 들판과 `noon-river.png` 같은 강가 그림은 1728×972, `noon-swatches.png` 같은 재질표는 1024×512다. 저해상도로 보이는 창에서도 실제 저장 크기는 동일하다.
3. **PNG 대조**에서 같은 크기의 그림을 연다. 평균은 전체 RGB 채널의 절대 차이다. 최대는 가장 다른 한 채널의 차이고 1 이내 픽셀은 세 채널 모두 1/255 이내인 픽셀이다. 알파는 제외한다. 입력 파일은 브라우저 안에서만 읽는다. 운영체제의 색 변환과 UI가 들어가는 화면 캡처는 피한다.
4. 틀린 위치를 좁힌다. 낮의 **직접 계산**에서 변화가 없고 반영을 켤 때만 틀리면 중간 타깃의 화면 Y, 부호 있는 부동소수 형식과 필터부터 확인한다. 여울만 다르면 수심 기준과 발의 위치·경과 시간, 재질표의 잎과 꽃만 다르면 타일 번호와 UV 방향을 확인한다.

## 기준 좌표와 색

1. 단위는 m와 초다. 오른손 좌표계에서 Y가 위고 XZ가 땅이다. 카메라는 로컬 −Z 방향을 본다. 월드 좌표를 옮길 때는 눈·해·접촉점·강·지면 원점과 노멀도 같은 기준으로 옮긴다. 예를 들어 Y 위, +Z 전방인 좌표계를 쓰면 Z를 한 번 반전하고 삼각형 감김도 확인한다. 원점을 카메라로 옮기는 엔진은 붓결과 바람을 읽기 전에 월드 원점을 복원한다.
2. 행렬은 열 우선이다. `eye = worldToView * vec4(world,1)`, `vViewPosition = -eye.xyz`라서 눈앞의 깊이는 양수다. `viewMatrix`는 같은 `worldToView`다. `viewToClip`만 대상의 깊이 범위와 Y 방향에 맞춘다. `riverLens` 계산에는 원래의 Y 위 투영을 쓴다.
3. 원시 텍스처의 첫 행은 v=0이다. 화면을 읽을 때는 왼쪽 아래 픽셀 중심이 (0.5, 0.5)다. 좌상단 원점이면 화면 높이에서 픽셀 Y를 빼거나, 중간 패스의 투영을 뒤집어 저장한 뒤 같은 좌표로 읽는다. 같은 축을 두 번 뒤집지 않는다. Godot 예제는 `river.gd`에서 반영을 정렬하고 `water.gdshader`에서 화면 픽셀을 변환한다.
4. 미술 배열과 조명은 선형 sRGB다. `#RRGGBB`만 sRGB에서 선형으로 한 번 바꾼다. 표본의 `textures/` 아래 파일은 모두 색 변환을 끈다. 구름·풀·반영·높이·마스크를 sRGB로 읽으면 물색, 밀도와 강 경계가 동시에 달라진다. 외부의 sRGB 자갈·모래 사진은 샘플러에서 선형화한다.
5. `paintGrade`는 원래 색조 모드에서 노출, 범위 제한, 채도와 명도 보존 색조, 하늘색 보정을 거친다. `paintAtDepth`는 그 결과를 게임의 sRGB 변환에 맞춰 인코딩하고 안개를 섞는다. 화면 전송 지수는 게임과 같은 0.41666이다. 검사기의 `paintOutput`은 광선에서 시점까지의 거리로 안개를 구한다. `sky`는 하늘색을 직접 출력하고 가려진 강바닥은 중복 보정을 건너뛴다. `mesh`의 최종 출력은 인코딩된 RGB에 직선 알파를 붙인다. UNORM 타깃에 쓰고 자동 sRGB 쓰기와 기본 톤 매핑을 끈다.
6. 선형 조명 타깃에서는 `paintLinear`처럼 선형으로 안개를 섞고 호스트가 마지막에 한 번 인코딩할 수 있다. Godot의 일반 재질 예제가 이 경로다. 색 변환 전후의 안개·알파 합성은 먼 곳과 얕은 여울에서 결과가 다를 수 있다. 픽셀 단위 비교는 `probe`의 동일한 합성 순서를 사용한다.

## 패스와 입력

`paint.json`의 `defaults`에 `frames[장면]`을 덮어쓴다. `noon`은 낮, `wade`는 발자국, `sunset`은 해 질 녘이다. `direct`는 낮과 같은 카메라에서 두 중간 결과를 읽지 않는 기준이다. `probe`는 전체 화면 삼각형에서 강을 가로지르는 광선을 구한다. 수면에 비치는 형상은 `scene.shapes`에서 굽고 물가 자체는 높이 자료로 표현한다. 이 그림에는 TPS 인물과 원본 맵이 포함되지 않는다.

| 순서 | 입력 | 출력과 용도 |
|---|---|---|
| `bank` | 월드 위치, 시점, `riverLand`, 하늘. `animeRealism=false`, `gouache=true`를 유니폼으로 준다. 현재 카메라 투영의 XY에 `profile.RIVER_PASSES.border`를 곱한다. | 320×176, RGBA16F 두 장. `riverMirror`는 강둑·나무·다리 색과 점유율, `riverClouds`는 맑은 하늘 대비 **부호 있는** 차이와 구름량이다. |
| `layer` | 같은 물 메시의 월드 위치와 `channelUV`, 위 반영, 구름, 지형 높이, 시간, 파문. `RIVER_LAYER` 매크로를 켠다. | 1024×576. `riverBase`는 선형 RGB와 시선 깊이다. 가는 선은 A=0으로 표시한다. RG16F `riverShield`는 수면 깊이와 깊은 구역의 강바닥 대체 가능 여부다. |
| `sky`, `ground`, 불투명 물체 | 하늘은 시선 방향, 땅은 노멀과 성장량, 접촉, 색, 직사광과 간접광을 받는다. | 하늘은 깊이 쓰기를 끈다. 지면과 인물은 깊이를 쓴다. `paintBed`가 참일 때만 물에 거의 가려진 강바닥을 단순하게 칠한다. 깊은 곳에도 물의 알파가 0.98이므로 바닥을 생략하면 색이 달라진다. |
| `water` | 같은 물 메시와 화면 픽셀, 자체 그림자 가시도, 두 중간 결과 | 깊이 검사 켬, 깊이 쓰기 끔, RGB는 SRC_ALPHA와 ONE_MINUS_SRC_ALPHA, 알파는 ONE과 ONE_MINUS_SRC_ALPHA로 합성한다. |

각 중간 타깃을 0으로 비우고 동일한 눈과 시각을 유지한다. 서로 겹치는 수면은 가까운 것만 남긴다. 준비한 타깃이 없으면 `riverLens`를 모두 0으로 두고 하늘을 직접 계산한다. 반영만 사용할 때는 `riverScreen=(0,0)`이다. 렌더 타깃 면적이 `1024×576×2.5`보다 큰 경우에만 넓은 물빛도 저장하고 `riverScreen=(1/W,1/H)`를 지면과 물에 똑같이 준다. 그림자, 접촉, 얇은 거품과 깊이 경계는 최종 해상도에서 다시 계산한다. 게임은 화면에서 사라진 물과 건널목을 따로 선별한다. 이식용 장면의 물은 하나로 이어진 평면이다.


### 정점, 빛과 시계

- `paint.json → mesh → 이름 → attributes`의 배열 순서가 정점 위치 번호다. `bank`, `layer`, `water`, `ground`, `sky`의 `world`는 월드 위치다. `channelUV.x`는 한쪽 물가에서 반대쪽까지 0~1이고 `channelUV.y`는 물길을 따라 누적한 거리를 `uWidth`로 나눈다. 예제 강은 X가 폭이고 −Z가 흐르는 방향이다.
- `sunMask`는 구조물과 인물이 만드는 직사광 가시도다. 1이면 해가 보인다. 실제 엔진에서는 정점값 대신 해당 픽셀의 그림자맵을 읽을 수 있다. 구름은 그 뒤에 한 번 더한다. `fogSunDir`은 표면에서 태양으로 가는 단위 벡터다. `sunIrradiance`와 `skyIrradiance`에는 Lambert의 1/π를 곱하기 전 입사광을 준다. 표본은 각각 `probeBeam`과 `probeSky`를 쓴다. 아래 반구는 `bounceIrradiance`다. 노멀의 Y 성분으로 두 반구를 보간한다. 지면의 `shadeGround`, 풀의 `shadeSpray`와 나무·돌의 `shadeProp`은 각 채널에서 직사광과 간접광 중 더 밝은 값을 택한다. 풀과 초지는 그 위에 같은 안료 보정을 받는다.
- `shadeProp`은 주광원 한 개와 금속·음영 맵이 없는 수목·바위에 맞춰져 있다. `rampCoordinate`가 구한 위치로 직사광을 칠한다. 간접광은 주광원 세기가 양수면 같은 위치, 0이면 밝은 끝을 읽는다. 줄기의 `shadeBark`는 그 다음에 적용한다.
- `water`, `ground`와 식생·소품은 `paintFogCoord`에서 정점별 시선과 안개 거리를 구해 `vAir`로 넘긴다. 정점에도 `cameraPosition`, `fogNear`, `fogHeight`와 `fogBasin`을 준다. 기기용 GLSL은 정점 블록 멤버에 `vs_`를 붙여 같은 이름의 프래그먼트 입력과 구분한다. JSON 오프셋은 각 블록의 0번부터 시작한다.
- `normalGrowth`의 XYZ는 월드 노멀, W는 거리 감쇠를 적용한 식생량이다. 게임의 원본 정점 속성 `fieldGrass`에 `1 − smoothstep(110, 175, distance(world, cameraPosition))`을 한 번만 곱한다. `contactMask`는 접촉 그림자, 밟힌 정도, 길의 옆 방향 위치, 바퀴 자국 세기다. 빈 곳은 `(0,0,.5,0)`이다. `terrainTint`는 선형 꼭짓점 색이고 기본은 흰색이다.
- `riverBed`의 XYZ는 깊은 곳의 척도, 물길 경계를 쓰는지, 여울인지다. `uRiverDetail`은 물 세부 설정이다. `uSky`는 하늘이 연결되지 않은 맵에 쓰는 선형 대체색이다.
- 움직임은 일시 정지 때 멈춘 게임 초로 갱신한다. CPU에서 배정밀도로 `riverPhase(seconds)`와 `riverScroll(seconds, flow)`를 만든다. 물결의 주기는 120초, 스크롤은 84m마다 되돌아온다. `flow`는 부호가 있는 m/s다. `cloudSlide(out, weather, seconds)`는 두 구름 무늬의 UV 오프셋을 만든다. 나뭇잎은 `SHADER_TIME_PERIOD`를 사용한다.
- `riverContact`는 실제로 물에 닿은 몸의 `(x,z,잠긴 깊이,이동 중 0 또는 1)`이다. `riverWakes`는 발이 닿았던 자리에 고정한 `(x,z,경과 초/수명,보폭 계수)`다. `profile.CURRENT`에 입수 범위, 수명, 좌우 발 간격과 걸음별 크기가 있다. 배열을 앞에서부터 채우고 `riverContactCount`, `riverWakeCount`를 각각 최대 4, 8로 제한한다. 걷는 동안 매 프레임 따라다니게 하지 않는다. 게임에서 발을 디딘 횟수와 협동 동기화는 `view/world/river-wakes.js`가 넘겨준다.

### 풀·수관·나무껍질·바위

나머지 다섯 프로그램은 오브젝트 위치 `position`, 햇빛 가시도 `sunMask`를 정점마다 받는다. `mesh[이름].attributes`의 마지막 슬롯 다음에 `mesh[이름].instance`가 이어진다. 인스턴스마다 `modelToWorld` 열 네 개를 float4로 준다. 순서는 X축, Y축, Z축, 원점이고 마지막 성분은 각각 0, 0, 0, 1이다. 간격은 행렬당 64바이트다. WebGL은 각 열에 `vertexAttribDivisor(slot,1)`을 지정한다. Metal 예제는 2번 버퍼에 `.perInstance`로 연결한다. 하나만 배치할 때도 같은 형식을 쓴다.

기울여 미는 전단 변환은 지원하지 않는다. 바라보는 방향은 회전과 평행 이동만으로 만든 `worldToView`에서 구한다. 미러링한 메시의 앞면과 그림자도 함께 확인한다.

| 프로그램 | 추가 데이터 |
|---|---|
| `grass` | 위가 v=0인 `uv`와 `grassTime`. 정점 단계에서 `meadowNoise`로 풍향과 색을 읽고 프래그먼트에서 `meadowSheet`의 윤곽을 자른다. 표본은 기본 풀과 꽃에 쓰는 바람을 보여 준다. 캐릭터에 밟히는 방향은 게임 쪽 입력이다. |
| `pine` | 로컬 `normal`, 선형 `color`, `uv`, `foliageTime`. `leafAtlas`는 `cedar`를 쓴다. |
| `oak` | 소나무와 같은 입력에 카메라 쪽을 향하는 잎의 `card.xy`, 겹친 수관의 원점과 크기 `crownFork.xyzw`를 추가한다. `leafAtlas`는 `oak`을 쓴다. |
| `bark` | 로컬 `normal`과 선형 `color`. `woodColor`는 나무 색이다. |
| `stone` | 로컬 `normal`. 바위의 어두운 면과 밝은 면은 `WOODLAND.slate`와 `WOODLAND.ledge`로, 이끼는 `stoneGrowth`로 조절한다. |

`grove/models.json`은 솔잎과 활엽수, 나무 기둥의 파일 위치와 정점 배치를 담는다. `columns`의 `offset`과 `bytes`는 바이트, `size`는 원소당 성분 수다. 열마다 연속된 float32 배열이고 인덱스는 32비트 정수다. `card`는 세 성분 중 앞의 두 성분만 넘긴다. `sunMask`는 별도로 제공한다. `grassTime`과 `foliageTime` 모두 게임 초를 `profile.SHADER_TIME_PERIOD`로 나눈 나머지다.

`index.html`과 `examples/Field.swift`는 같은 재질·메시를 쓰는 위치를 한 버퍼에 올린다. 기본 표본의 342개 풀은 한 번에 그린다. 이들이 다른 방향으로 흔들리는지, 다리와 나무껍질이 같은 재질을 쓰면서 각자의 결을 유지하는지 확인한다. 인스턴스 수를 정점 수에 곱해 정점 버퍼를 만들 필요가 없다.

### 지도와 텍스처

`textures`의 모든 파일은 헤더가 없는 리틀 엔디언이다. 행에 패딩이 없고 큰 밉부터 차례로 들어 있다. 크기를 절반씩 내림해 각 축이 최소 1이 되게 한다. `levels=1`이면 선형, 여러 단계면 삼선형 필터다. `repeat=false`는 가장자리 고정이다. 단계가 없는 R16F와 RGBA16F도 선형 보간을 사용한다.

| 입력 | 저장 방법 |
|---|---|
| `uShoreHeights` | `sampleShore(height,[x0,x1,z0,z1])`를 사용한다. `uShoreOrigin=(x0,z0)`, `uShoreSize=(nx·step,nz·step)`다. 마지막 칸이 범위 밖까지 이어지는 경우에도 실제 칸 수와 간격을 쓴다. 한 칸의 중심에서 읽은 땅 높이에서 `uShoreBase=base`를 빼고 R16F에 쓴다. Y 위 수면과의 차이가 수심이다. |
| `riverLand` | 중점이 XZ 원점인 `nx×nz` 격자다. `profileBank(nx,nz,dx,dz,heightAt,shapes,half,metres)`는 실제 높이를 읽고 16비트로 저장한다. `half`는 수→16비트 패턴, `metres`는 역변환이다. `riverGrid=(1/(nx·dx),1/(nz·dz))`다. R은 땅, GB는 다리·수관의 아래와 위, A는 수관 종류 또는 음수인 다리다. A가 0인 곳의 R−G는 다음 형상까지 건너뛸 수 있는 거리다. |
| `toonRamp` | `textures/tints.rgba8`에 게임의 수목과 돌이 쓰는 `surface` 행만 넣었다. 너비 128, 높이 1이다. RGB는 선형 곱셈 계수이고 알파는 채도의 절반이다. v=0.5에서 읽는다. 선형 필터, 가장자리 고정, 밉 없음, sRGB 변환 끔. |
| `groundMask` | `.5+world.xz*inverseField`에서 바위, 모래, 마당, 길을 RGBA로 읽는다. |
| `cloudShadowMap`, `riverBrush`, `groundNoise`, `meadowNoise`, `barkNoise`, `stoneNoise` | `cloudPixels()` 한 장을 공유한다. R은 넓은 구름량, G는 뭉친 무늬다. 덮임 임계값도 같은 데이터에서 `cloudLevel`로 계산한다. |
| `fieldMarks`, `meadowSheet` | `drawMarks`와 `drawSprays`로 만든다. Canvas 원본은 위아래를 한 번 뒤집어 저장했다. 풀은 가로 14칸이며 R은 접힘, G는 꽃잎, B는 꽃가루, A는 잘라낼 윤곽이다. |
| `tileRock`, `tileBank` | 표본의 `textures/`에는 독립적으로 만든 선형 색의 바위·모래 타일을 넣었다. 실제 게임은 sRGB 이미지에서 선형 색을 읽는다. |

#### 게임 지형을 그릴 때의 필터와 색공간

지면의 색이 맞아도 먼 강둑에서 자갈의 크기나 풀밭의 붓자국이 다르게 보이면 밉과 이방성 필터를 먼저 확인한다. 게임의 기본 과슈로 강 건너를 볼 때 다음과 같이 연결한다.

| 실제 지도 입력 | GPU가 읽는 형식 | 주소와 필터 |
|---|---|---|
| `tileRock`, `tileBank` | sRGB 8비트 RGBA. 하드웨어가 RGB만 선형화 | 반복, 삼선형, 이방성 4배 |
| `fieldMarks` | 선형 8비트 RGBA | 반복, 삼선형, 이방성 4배 |
| `groundNoise`, `cloudShadowMap` | 선형 8비트 RGBA. 같은 무늬를 공유 | 반복, 삼선형, 이방성 1배 |
| `groundMask` | 선형 8비트 RGBA | 가장자리 고정, 삼선형, 이방성 1배 |
| `riverShield` | 선형 16비트 부동소수점 RG | 가장자리 고정, 밉 없이 선형 |

로딩할 때 샘플러를 만들어 같은 설정끼리 공유한다. 게임의 `toneMappingExposure`는 `exposure`로, 직사광과 위아래 반구광은 각각 `sunIrradiance`, `skyIrradiance`, `bounceIrradiance`로 연결한다.

검수용 묶음의 `references/river-device/`에는 게임에서 읽은 지형과 하늘의 입력, 그림자가 이미 드리운 곳과 물 아래 가려지는 바닥을 비교하는 예가 있다. 각 `raw/capture.json`에 기록된 `srgb8`은 위 표의 sRGB 형식이고 `rgba8`은 선형이다. 표본을 새로 내보낼 때는 과거 교전 자료를 포함하지 않는다.

### 다른 렌더러에서 연결할 때

1. `glsl/*.glsl`을 직접 사용하면 `paint.json → stages` 순서로 같은 파일을 한 번씩 넣는다. `river` 앞에 `vRiverWorld`, `vRiverUv`, `vViewPosition`을 선언한다. `base`에는 `RIVER_LAYER`를 정의한다. `mirrorSky`는 반영과 하늘에 쓴다. 두 곳 모두 `gouache=true`, `animeRealism=false`를 넘긴다. 같은 패스에 `shared`와 중복 선언하지 않는다. 최종 화면에는 `air`를 넣는다. `bed`를 사용할 때는 지면과 `riverScreen`을 먼저 선언한다. 풀의 `sprayMotion`, `sprayTile`, `sprayPaint`는 정점에서, `flowerPaint`와 `leafPaint`는 프래그먼트에서 쓴다. 나무는 `lighting` 다음에 `tints`를 포함하고 가까운 `paintOak`·`paintPine`과 먼 `paintFarOak`·`paintFarPine`을 따로 고른다.
2. `mesh/device` 정점은 set 1이다. `mesh[이름].vertex`에서 `bytes`, `uniforms`, `samplers`를 읽는다. binding 0에 `worldToView`와 `viewToClip`을 64바이트씩 이어 쓴다. 풀·수관은 시간도 바이트 128에 쓴다. 안개 입력은 패스별 `vertex.uniforms`에서 오프셋을 확인한다. 인스턴스 행렬은 별도 정점 스트림에 넣는다. 풀 정점의 `meadowNoise`를 따로 연결한다. 프래그먼트는 set 0, binding 0에 `mesh[이름].bytes`만큼 할당해 `uniforms`의 바이트 오프셋대로 채운다. bool·int는 32비트 정수, 나머지는 float32다. 행렬은 열마다, vec4 배열은 원소마다 16바이트다. 남은 공간은 0으로 둔다. `samplers`가 가리키는 슬롯에 텍스처와 샘플러를 함께 준다.
3. HLSL 5.0은 단계별 b0와 tN·sN, Metal은 단계별 buffer(0)와 texture(N)·sampler(N)을 쓴다. Metal의 진입점은 `paint_이름_vert`와 `paint_이름_frag`다. 정점 버퍼는 1번, 인스턴스 버퍼는 2번에 둔다. 변환기가 만든 내부 변수명보다 슬롯과 오프셋을 기준으로 연결한다. HLSL의 `row_major`는 역순의 `mul`과 짝을 이룬다. 같은 바이트를 넣을 때 재차 전치하지 않는다. 월드 변환과 조명, 그림자를 대상의 렌더 파이프라인에 연결하는 작업은 남는다.
4. Godot의 `godot/materials.gd`가 재질을 연결한다. `godot/draws.gd`는 버퍼와 파이프라인을 처음 한 번 만든다. `godot/river.gd`는 렌더 스레드에서 반영과 물빛을 그려 [Texture2DRD](https://docs.godotengine.org/en/stable/classes/class_texture2drd.html)로 재질에 연결한다. 매 프레임 CPU가 그림을 읽는 동작은 없다. GPU에서 그림을 읽는 작업은 검사기와 `--capture` 실행에 한정한다.
