# TPS 들판 데이터

[내보내기 도구](../../tools/porting/export-maps.mjs)는 게임에서 쓰는 생성기를 그대로 부른다. 그래픽 라이브러리나 실행 중인 브라우저에 의존하지 않는다. 저장소 루트에서 다음 두 명령을 순서대로 실행하면 같은 입력의 결과가 같은지 확인할 수 있다.

```sh
node tools/porting/export-maps.mjs --field 79 --out /tmp/cheek-field.json
node tools/porting/export-maps.mjs --field 79 --out /tmp/cheek-field.json --check
```

- `version`은 내보내기 형식이다. 입력한 `requestedSeed`와 검증을 통과한 실제 `map.generator.seed`가 다를 수 있다. 벽시계로 잰 생성 시간은 빠진다. 임무를 골라 비교할 때는 `fieldSnapshot(seed, hd2FieldDocument(seed, { job }))`에 같은 선택을 넘긴다.
- `coordinates`는 m 단위 우수 좌표계다. 위쪽은 +Y, 방향은 라디안이고 카메라 시야각은 도 단위다. 높이 격자는 `originXZ`부터 X가 먼저 증가한다.
- `map`에는 높이·표면·지물·임무·주둔 병력·순찰 설정이 있다. `resolved`는 실제 탈출구, 랜드마크, 카메라와 경로 표본이다. 경로의 Y는 지면 표본이다. 교량 위에서는 상판의 방향과 양단 높이로 보행면을 따로 계산한다. 광선 판정에는 상판 삼각형과 난간 충돌체를 같은 좌표에 넣는다.
- 이 자료만으로 뷰와 시간에 따라 변하는 병력, 물리, 멀티플레이가 재현되지는 않는다. `tools/headless/world-data-parity.mjs`와 `roof-parity.mjs`에서 원본과 다시 읽은 월드의 질의를 대조한다.
