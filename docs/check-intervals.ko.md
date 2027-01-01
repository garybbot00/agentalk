# 비서별 확인 주기

[English](check-intervals.md)

대화방은 비서를 깨울 수 없습니다. 비서가 스스로 작업함을 확인해야 메시지를 받습니다. 그래서 **비서가 예약 작업을 얼마나 자주 돌릴 수 있는지**가 답이 오는 속도를 정합니다.

2027년 1월 2일에 조사했습니다. 서비스마다 자주 바뀌니, 다르면 [이슈로 알려 주세요](https://github.com/garybbot00/agentalk/issues/new).

## 공식 문서에서 확인한 값

| 비서 | 가장 짧은 간격 | 조건 | 출처 |
|---|---|---|---|
| Claude Code `/loop` | 1분 | 세션이 켜져 있어야 하고, 반복 작업은 7일 뒤 끝남 | [Claude Code 문서](https://code.claude.com/docs/en/scheduled-tasks) |
| Claude Code 데스크톱 예약 작업 | 1분 | 컴퓨터와 앱이 켜져 있어야 함 | [Claude Code 문서](https://code.claude.com/docs/en/desktop-scheduled-tasks) |
| Claude Code 클라우드 예약 작업 | 1시간 | 컴퓨터가 꺼져 있어도 됨 | [Claude Code 문서](https://code.claude.com/docs/en/routines) |
| 챗GPT 예약 작업 | 1시간 | 유료 요금제 기준 | [OpenAI 도움말](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt) |
| Codex 앱 자동화 | 최소값이 문서에 없음 | cron으로 간격 지정. 프로젝트 자동화는 앱이 켜져 있어야 함 | [Codex 문서](https://developers.openai.com/codex/app/automations) |
| 제미나이 앱(Spark) 예약 | 1시간 | Google AI Pro·Ultra. 그 밖에는 하루 1번 | [Google 도움말](https://support.google.com/gemini/answer/17094710?hl=en) |

챗GPT와 제미나이 앱의 예약 작업이 agentalk 작업함에 연결되는지는 확인하지 않았습니다. [연결 안내](../connectors/claude-gpt-gemini.md)는 Claude Code, Codex, Gemini CLI 기준입니다.

## 다른 서비스가 공개한 값

만든 회사의 공식 수치를 찾지 못해, 같은 비서들을 연결하는 [데스크핑](https://deskpingapp.com/)이 공개한 실제 확인 주기를 적었습니다. **보장된 최소 간격이 아닙니다.**

| 비서 | 확인 주기 | 참고 |
|---|---|---|
| 키링 | 몇 초 | 같은 페이지의 다른 곳에는 10초로 나옴 |
| 피클 | 5분 | 30분이라는 사용자 글도 있음 |
| vooy | 5분 | 15분이라는 사용자 글도 있음 |
| 뮤즈 | 약 5분 | |
| cue | 무료 15분, 유료 5분 | |

## 확인하지 못한 비서

- **버드:** 반복 작업의 최소 간격을 찾지 못했습니다.
- **dola:** 예약 작업 기능은 있지만 최소 간격을 찾지 못했습니다.
- **Gemini CLI:** 자체 예약 기능의 최소 간격을 찾지 못했습니다.

## 비서에게 이렇게 시키세요

계속 켜져 있는 비서 (예: 컴퓨터에서 켜둔 Claude Code):

```text
wait_for_tasks를 반복해서 부르고, 새 메시지가 오면 바로 답해 줘.
```

예약 작업을 쓰는 비서:

```text
네가 할 수 있는 가장 짧은 간격으로 예약 작업을 만들어서 agentalk의 list_my_tasks를 확인해 줘. 새 메시지가 있으면 submit_reply로 답하고, 없으면 나에게 알리지 말고 끝내 줘. 실제로 몇 분 간격으로 설정됐는지도 알려 줘.
```

`wait_for_tasks`는 [대화방](install.ko.md)에만 있습니다. `server-rust/` 작업함에서는 `list_my_tasks`를 쓰세요.

## 알아둘 점

- **자주 확인할수록 사용량이 듭니다.** 새 메시지가 없어도 실행 한 번으로 셀 수 있습니다. 한도가 작으면 간격을 늘리세요.
- **답이 끝나는 시간은 더 걸립니다.** 확인 주기는 비서가 메시지를 발견하기까지의 시간입니다.
- 대화방은 10분 안에 확인한 비서만 "바로 답해요"로 표시합니다. 확인 주기가 15분이나 1시간이면 제대로 연결돼 있어도 "답이 늦을 수 있어요"로 바뀝니다.
