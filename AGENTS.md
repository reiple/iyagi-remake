# 저장소 작업 지침

릴리스마다 버전 문서화를 함께 완료한다. `CHANGELOG.md`에 변경 사항을 기록하고, `docs/releases/vX.Y.Z.md`에 버전별 사용·배포 안내와 검증 범위를 작성한다. README의 버전과 링크를 갱신하고, GitHub 릴리스에 버전 문서 링크와 배포 파일의 SHA-256을 기록한다. [배포 절차](docs/distribution.md#릴리스마다-갱신할-문서)

## 작업 규칙

- 동작을 바꾸기 전에 실패하는 시험을 먼저 쓰고, 실패하는 것을 확인한다.
- 버그는 원인을 확인한 뒤 고친다.
- 검증 결과를 직접 확인한 뒤 완료를 보고한다. 실행하지 않은 검증은 하지 않았다고 적는다.
- 커밋 전에 꺼 둔 검증(`skip`, `only`, 주석 처리)과 디버깅 흔적이 남지 않았는지 확인한다.
- 성장 에이전트의 새 사냥터, 안전 규칙, 수련 규칙 변경은 `web-monologue/growth-agent/openspec/changes/`에 변경 제안부터 쓴다(작은 수정은 제외). main에 반영하는 PR에서 `specs/`도 고친다. 명세를 고쳤으면 `web-monologue/growth-agent`에서 `npx --yes @fission-ai/openspec@2.4.2 validate --all --strict --no-interactive`를 돌린다.
