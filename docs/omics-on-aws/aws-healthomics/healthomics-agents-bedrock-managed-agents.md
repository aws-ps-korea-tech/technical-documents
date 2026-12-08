---
title: "Amazon Bedrock Managed Agents와 AgentCore Runtime으로 AWS HealthOmics 워크플로 에이전트 구성하기"
description: "AWS HealthOmics 워크플로 실행과 결과 보고서 작성을 에이전트 두 개로 나누고, 오래 걸리는 실행을 이벤트로 이어 받는 아키텍처와 시험 환경에서 확인한 범위"
slug: /omics-on-aws/aws-healthomics/healthomics-agents-bedrock-managed-agents
keywords:
  - AWS HealthOmics
  - Amazon Bedrock Managed Agents
  - Amazon Bedrock AgentCore Runtime
  - AWS Step Functions
tags:
  - aws-healthomics
  - amazon-bedrock
  - agents
customProps:
  contentId: healthomics-agents-bedrock-managed-agents
  locale: ko
  sourceLocale: ko
  publicationStatus: published
  translationStatus: source
  sectors:
    - healthcare-life-sciences
    - education-research
  audiences:
    - builder
    - partner
    - researcher
  contentType: architecture
  level: advanced
  awsServices:
    - Amazon Bedrock
    - Amazon Bedrock AgentCore
    - AWS HealthOmics
    - AWS Step Functions
    - Amazon EventBridge
    - AWS Lambda
    - Amazon S3
    - Amazon DynamoDB
    - Amazon Cognito
    - Amazon CloudFront
  maintainers:
    - hmkim
  lastReviewed: "2026-12-09"
---

## 한눈에 보기 {#summary}

유전체 분석 워크플로는 한 번 실행하는 데 몇 분에서 몇 시간이 걸립니다. 반면 대화형 에이전트(사용자의 요청을 받아 도구를 스스로 골라 호출하는 AI 프로그램)는 요청 하나를 몇 초에서 몇 분 안에 끝내는 구조가 일반적입니다. 이 문서는 두 시간 척도를 연결하는 아키텍처를 설명합니다.

- **해결하려는 문제:** "이 FASTQ 파일로 품질 검사를 실행하고 결과를 보고서로 정리해 달라"는 요청을 에이전트가 처리하되, 워크플로가 끝날 때까지 에이전트와 서버가 계속 기다리지 않게 합니다.
- **권장 설계:** 에이전트의 실행 루프는 Amazon Bedrock Managed Agents for OpenAI(이하 BMA, 프리뷰)에 맡기고, 도구는 Amazon Bedrock AgentCore Runtime에서 실행합니다. 에이전트는 AWS HealthOmics 실행을 시작한 뒤 실행 ID만 돌려주고 멈춥니다. 실행이 끝나면 Amazon EventBridge 이벤트가 AWS Step Functions의 대기 단계를 풀고, 같은 대화(세션)에서 결과 정리를 이어 갑니다.
- **확인한 범위:** 2026-12-03부터 2026-12-06까지 미국 동부(버지니아 북부) 리전의 시험 계정에서 이 구조를 구현해 실행했습니다. 단일 워크플로 실행은 1회, 워크플로 실행 뒤 보고서를 만드는 연결 실행은 2회 끝까지 통과했습니다. 반복 실행 시 결과가 같은지는 측정하지 않았습니다.
- **주의:** BMA는 프리뷰 기능이고 API와 권한 이름이 바뀔 수 있습니다. 이 문서의 BMA 관련 사실은 2026-12-08에 공식 문서와 대조했습니다.

## 대상 독자와 적용 범위 {#audience-and-scope}

이 문서는 AWS HealthOmics 워크플로를 운영하면서 에이전트를 붙이려는 개발자, 파트너와 연구 인프라 담당자를 위한 것입니다. AWS Lambda, AWS Step Functions와 IAM(누가 어떤 AWS 작업을 할 수 있는지 제어하는 권한 체계)의 기본 사용 경험이 있다고 가정합니다.

이 설계가 적합한 경우는 다음과 같습니다.

- 실행할 워크플로가 미리 정해져 있고, 에이전트는 파라미터 확인, 실행, 결과 정리를 맡습니다.
- 워크플로 실행 시간이 대화 한 턴보다 훨씬 깁니다.
- 보고서에 들어가는 숫자가 원본 결과 파일과 같아야 합니다.

다음 경우에는 적용하지 않습니다.

- 처리 위치가 국내 리전이어야 하는 데이터. BMA 프리뷰는 미국 리전 세 곳에서만 제공됩니다.
- 운영 환경의 필수 업무. 프리뷰 기능은 변경될 수 있습니다.
- 에이전트가 다음에 부를 에이전트를 스스로 정해야 하는 구성. BMA 프리뷰는 하위 에이전트를 지원하지 않습니다.

이 문서에서 쓰는 용어는 다음과 같습니다.

| 용어 | 쉬운 설명 |
|---|---|
| 세션 | 에이전트 하나와 나누는 대화 하나. 모델, 지침, 도구, IAM 역할과 실행 환경을 지정합니다. |
| 턴 | 메시지 하나를 처리하는 작업 단위. 도구 호출과 답변 작성을 포함합니다. |
| 실행 환경 | 에이전트가 요청한 명령과 도구가 실제로 실행되는 고객 계정의 컴퓨팅입니다. |
| MCP(Model Context Protocol) | 에이전트가 외부 도구를 호출할 때 쓰는 표준 규약입니다. |
| STDIO MCP 서버 | 실행 환경 안에서 프로세스로 실행되고 표준 입출력으로 통신하는 MCP 도구 서버입니다. |
| task token | Step Functions가 "외부 신호가 올 때까지 기다리는" 단계에서 발급하는 표입니다. 이 표를 돌려보내면 대기가 풀립니다. |
| 실행(run) | AWS HealthOmics에서 워크플로를 한 번 실행한 단위입니다. |

## 요구사항과 가정 {#requirements-and-assumptions}

서비스 문서에서 확인한 사실은 다음과 같습니다(확인 날짜 2026-12-08).

- BMA 프리뷰는 `bedrock-mantle` 엔드포인트를 통해 미국 동부(버지니아 북부), 미국 서부(오레곤), 미국 동부(오하이오)에서 제공됩니다. 세션 입력은 텍스트이고 하위 에이전트는 지원하지 않습니다. 문서가 지원 범위로 적은 도구 연결 방식은 실행 환경 안의 STDIO MCP 서버입니다. ([프리뷰 제공 범위와 제한](https://docs.aws.amazon.com/bedrock/latest/userguide/bedrock-managed-agents-openai-quotas-limitations.html))
- 세션 상태가 `idle`이라는 것만으로는 요청한 작업이 성공했다고 볼 수 없습니다. 결과 아이템과 종료 이벤트를 확인해야 합니다. ([세션, 이벤트와 결과](https://docs.aws.amazon.com/bedrock/latest/userguide/bedrock-managed-agents-openai-sessions.html))
- AWS HealthOmics는 실행 상태 변경을 `Run Status Change` 이벤트로 EventBridge에 보내며, 전달은 최선 노력(best effort) 방식입니다. ([HealthOmics와 EventBridge](https://docs.aws.amazon.com/omics/latest/dev/eventbridge.html))
- Step Functions 표준 워크플로는 task token을 돌려받을 때까지 기다리는 콜백 방식을 지원합니다. ([서비스 통합 패턴](https://docs.aws.amazon.com/step-functions/latest/dg/connect-to-resource.html))

설계를 위해 둔 가정은 다음과 같습니다.

- 에이전트가 실행할 수 있는 워크플로는 운영자가 허용 목록으로 정합니다.
- 입력은 사용자가 올린 파일이며 공개 가능한 시험 데이터입니다.
- 사용자는 로그인한 뒤에만 작업을 요청하고 자신의 결과만 조회합니다.
- 에이전트 사이의 실행 순서는 미리 정한 고정 순서입니다.

## 아키텍처 {#architecture}

![사용자 요청이 Amazon CloudFront와 AWS Lambda Web Function을 거쳐 AWS Step Functions로 전달되고, Step Functions가 Amazon Bedrock Managed Agents 세션을 통해 AgentCore Runtime의 도구로 AWS HealthOmics 실행을 시작한 뒤, 실행 완료 이벤트가 Amazon EventBridge를 거쳐 같은 세션을 다시 시작하는 흐름](./_assets/healthomics-agents-bma-architecture.png)

### 구성 요소 {#components}

| 구성 요소 | 역할 |
|---|---|
| Amazon CloudFront, AWS Lambda Web Function | 사용자 요청을 받는 HTTPS 입구와 API입니다. 작업을 만들고 Step Functions 실행을 시작한 뒤 작업 ID를 바로 돌려줍니다. |
| Amazon Cognito | 사용자 로그인입니다. API는 로그인 토큰을 검증하고, 다른 사용자의 작업은 없는 것처럼 응답합니다. |
| AWS Step Functions(표준 워크플로) | 에이전트를 부르는 순서를 정하고, 워크플로 실행이 끝날 때까지 기다립니다. |
| 세션 드라이버(Lambda 함수) | BMA 세션을 만들고, 메시지를 보내고, 턴이 끝났는지 판단하고, 결과 파일을 씁니다. |
| Amazon Bedrock Managed Agents(BMA) | 모델 호출과 도구 호출을 반복하는 실행 루프와 대화 상태를 관리합니다. |
| AgentCore Runtime(에이전트마다 1개) | 세션마다 분리된 실행 환경입니다. BMA와 연결되는 exec server와 STDIO MCP 도구 서버가 들어 있습니다. |
| 실행 에이전트 | HealthOmics 도구 5개(`list_workflows`, `list_inputs`, `start_run`, `get_run`, `list_run_outputs`)만 사용합니다. |
| 보고서 에이전트 | 보고서 도구(`read_results`, `read_fastqc`, `create_chart`, `create_documents`)만 사용합니다. |
| Amazon EventBridge 규칙, 재개 Lambda 함수 | HealthOmics 실행 종료 이벤트를 받아 대기 중인 Step Functions 실행을 다시 진행시킵니다. |
| Amazon S3, Amazon DynamoDB | S3는 입력 파일, 결과 파일과 보고서를 저장합니다. DynamoDB는 작업 상태, 세션 ID, 실행 ID와 task token을 저장합니다. |

### 요청 처리 흐름 {#request-flow}

1. 사용자가 입력 파일을 올리고 작업을 요청합니다. API는 Step Functions 실행을 시작하고 작업 ID를 돌려줍니다.
2. 세션 드라이버가 실행 에이전트의 BMA 세션을 만들고 요청 문장을 보냅니다.
3. 실행 에이전트가 허용된 워크플로와 필수 파라미터를 확인하고 `start_run`으로 HealthOmics 실행을 시작합니다. 도구가 실행 ID를 돌려주면 에이전트는 실행 ID를 보고하고 턴을 끝냅니다.
4. Step Functions가 task token을 발급하고 대기 단계에 들어갑니다. 세션 드라이버는 실행 ID와 task token을 DynamoDB에 저장한 직후 실행 상태를 한 번 더 조회합니다. 이미 끝났다면 바로 대기를 풉니다.
5. HealthOmics가 실행 종료 이벤트를 보내면 재개 Lambda 함수가 실행 ID로 task token을 찾아 Step Functions에 돌려보냅니다.
6. 세션 드라이버가 같은 세션에 "실행이 끝났다"는 메시지를 보냅니다. 실행 에이전트는 `get_run`과 `list_run_outputs`를 호출해 상태와 출력 파일을 정리하고, 세션 드라이버가 결과 파일을 S3에 씁니다.
7. 실행 에이전트의 결과가 성공일 때만 보고서 에이전트를 새 세션으로 실행합니다. 보고서 에이전트는 결과 파일과 출력 파일을 도구로 읽어 문서와 차트를 만듭니다.
8. 사용자는 작업 ID로 단계별 상태와 결과를 조회하고, 유효 시간이 짧은 링크로 보고서를 내려받습니다.

### 세션 생성 요청 {#session-request}

다음은 시험에서 실행 에이전트 세션을 만들 때 사용한 요청 본문입니다. `POST /openai/v1/agents/sessions`로 보내며 AWS Signature Version 4(서비스 이름 `bedrock-mantle`)로 서명합니다.

```json
{
  "agent": {
    "model": "openai.gpt-6.1-sol",
    "instructions": "<AGENT_INSTRUCTIONS>",
    "tools": [
      {
        "type": "mcp",
        "server_label": "healthomics",
        "transport": {
          "type": "stdio",
          "command": "/opt/bma/.venv/bin/python",
          "args": ["/opt/bma/tools/omics_mcp.py", "--job-id", "<JOB_ID>"],
          "cwd": "<WORKSPACE_DIRECTORY>",
          "env_vars": [
            "DATA_BUCKET",
            "OMICS_RUN_ROLE_ARN",
            "ALLOWED_WORKFLOWS",
            "AWS_REGION",
            "AWS_CONTAINER_CREDENTIALS_FULL_URI",
            "AWS_CONTAINER_AUTHORIZATION_TOKEN"
          ]
        },
        "allowed_tools": [
          "list_workflows",
          "list_inputs",
          "start_run",
          "get_run",
          "list_run_outputs"
        ]
      }
    ]
  },
  "environment": {
    "type": "aws_bedrock_agentcore",
    "runtime_arn": "<RUNTIME_ARN>",
    "runtime_qualifier": "DEFAULT",
    "workspace_directory": "<WORKSPACE_DIRECTORY>"
  },
  "role_arn": "<SESSION_ROLE_ARN>",
  "stream": false
}
```

| 자리표시자 | 의미와 확인 방법 |
|---|---|
| `<AGENT_INSTRUCTIONS>` | 에이전트 지침 문장입니다. 시험에서는 "허용된 도구만 쓴다, 빠진 필수 값을 추측하지 않는다, 실행 ID를 받으면 멈춘다"는 내용을 넣었습니다. |
| `<JOB_ID>` | API가 작업을 만들 때 발급한 ID입니다. 도구 서버가 이 작업의 입력과 출력 위치만 다루도록 인수로 넘깁니다. |
| `<RUNTIME_ARN>` | AgentCore Runtime의 ARN입니다. AgentCore CLI의 `agentcore status` 출력에서 확인합니다. |
| `<SESSION_ROLE_ARN>` | BMA가 모델 호출과 Runtime 실행에 사용하는 세션 역할의 ARN입니다. |
| `<WORKSPACE_DIRECTORY>` | Runtime 컨테이너 안에서 에이전트가 작업하는 폴더의 절대 경로입니다. 컨테이너 이미지를 만들 때 정한 경로를 사용하며, 공식 예제는 `/mnt/workspace`를 사용합니다. |

`env_vars`에는 실행 환경의 환경 변수 **이름**만 적습니다. 값은 요청에 넣지 않습니다. 목록의 마지막 두 이름은 도구 프로세스가 Runtime 역할의 임시 자격 증명을 받는 데 필요한 변수입니다. 명령과 경로는 컨테이너 안의 절대 경로를 사용합니다.

### 완료 신호 연결 {#completion-signal}

EventBridge 규칙은 종료 상태의 실행 이벤트만 재개 Lambda 함수로 보냅니다.

```json
{
  "source": ["aws.omics"],
  "detail-type": ["Run Status Change"],
  "detail": {
    "status": ["COMPLETED", "FAILED", "CANCELLED", "DELETED"]
  }
}
```

재개 Lambda 함수는 이벤트의 `detail.runId`로 DynamoDB 보조 인덱스를 조회해 task token을 찾고 `SendTaskSuccess`를 호출합니다. 이벤트 전달이 최선 노력 방식이므로 두 가지 보완 장치를 둡니다.

- 대기 단계에 들어갈 때 실행 상태를 직접 조회합니다. 이벤트가 task token 저장보다 먼저 도착한 경우를 처리합니다.
- 대기 단계에 제한 시간(시험에서는 4시간)을 둡니다. 제한 시간이 지나면 다음 단계가 실행 상태를 직접 조회해 결과를 정리합니다.

### 공통 결과 형식 {#result-format}

모든 에이전트는 같은 형식의 결과 파일을 `jobs/<JOB_ID>/<STEP>/result.json`에 남깁니다. 화면이나 다음 에이전트는 이 파일만 읽습니다. 다음은 실행 에이전트의 결과 예시이며, `<JOB_ID>`, `<SESSION_ID>`, `<RUN_ID>`는 각각 작업, BMA 세션, HealthOmics 실행의 식별자입니다. `<STEP>`은 작업 안에서 에이전트 단계를 구분하는 이름이며, 이 예시에서는 실행 에이전트 단계인 `a1`입니다.

```json
{
  "agent": "a1-omics",
  "jobId": "<JOB_ID>",
  "sessionId": "<SESSION_ID>",
  "input": {"request": "Run the FastQC workflow on the uploaded FASTQ file."},
  "output": {
    "runId": "<RUN_ID>",
    "runStatus": "COMPLETED",
    "outputs": [
      {"key": "jobs/<JOB_ID>/a1/omics/<RUN_ID>/pubdir/fastqc/sample_fastqc.zip", "bytes": 245310}
    ]
  },
  "tool_calls": [
    {"name": "list_workflows", "error": null},
    {"name": "start_run", "error": null},
    {"name": "get_run", "error": null},
    {"name": "list_run_outputs", "error": null}
  ],
  "artifacts": ["jobs/<JOB_ID>/a1/omics/<RUN_ID>/pubdir/fastqc/sample_fastqc.zip"],
  "status": "SUCCEEDED",
  "error": null,
  "started_at": "2026-12-04T05:06:58+00:00",
  "finished_at": "2026-12-04T05:14:14+00:00"
}
```

위 예시의 파일 이름과 크기는 형식을 보여 주기 위한 값입니다.

## 설계 결정 {#design-decisions}

| 결정 | 선택 | 이유 | 대안과 선택 기준 |
|---|---|---|---|
| 에이전트 사이의 순서 제어 | Step Functions가 고정 순서로 호출 | BMA 프리뷰는 하위 에이전트를 지원하지 않습니다. 실행 기록이 남아 실패 지점을 찾기 쉽습니다. | 순서를 모델이 정해야 하면 실행 루프를 직접 운영하는 에이전트 프레임워크가 필요합니다. |
| 세션 단위 | 에이전트 하나에 세션 하나, Runtime과 역할도 따로 | HealthOmics 실행 권한은 실행 에이전트의 Runtime에만, 보고서 쓰기 권한은 보고서 에이전트의 Runtime에만 둡니다. | 한 세션에 모든 도구를 넣으면 구성은 단순하지만 권한을 나눌 수 없습니다. |
| 오래 걸리는 작업 | 시작과 상태 조회를 나누고 이벤트로 재개 | 에이전트와 Lambda 함수가 실행 종료를 기다리며 점유되지 않습니다. Lambda 함수의 최대 실행 시간(15분)에도 걸리지 않습니다. | 실행이 수십 초 안에 끝나면 한 턴 안에서 상태를 조회하는 편이 단순합니다. |
| 턴 완료 판단 | 세션 상태가 `idle`이고 새 답변 아이템이 있을 때만 완료 | `idle`만으로는 성공을 알 수 없습니다. 시험에서도 답변이 없는 턴이 `idle`로 보였습니다. | 진행 상황을 실시간으로 보여 줘야 하면 이벤트 스트림을 함께 사용합니다. |
| 실행 대상 제한 | 도구가 허용 목록으로 확인 | 지침만으로는 모델의 선택을 보장할 수 없습니다. 도구 구현이 허용 목록 밖의 워크플로를 거부합니다. | 허용 목록을 IAM 정책의 리소스 범위와 함께 두면 이중으로 제한됩니다. |
| 출력 위치와 실행 역할 | 도구가 고정, 모델은 지정 불가 | 모델이 임의의 S3 위치나 역할을 지정하지 못하게 합니다. | 사용자가 출력 위치를 골라야 하면 API가 검증한 값을 도구에 전달합니다. |
| 보고서의 숫자 | 도구가 원본 파일에서 읽어 표와 차트를 생성 | 모델이 숫자를 계산하거나 옮겨 적다가 틀리는 경우를 줄입니다. | 본문 문장은 모델이 작성하므로 사람의 검토가 필요합니다. |
| 메시지 재전송 | 읽기 요청만 재시도, 메시지 전송은 재시도 안 함 | 같은 메시지가 두 번 전달되면 실행이 두 번 시작될 수 있습니다. | 전송 결과가 불확실하면 세션 아이템을 조회해 접수 여부를 먼저 확인합니다. |

## 보안 경계 {#security-boundaries}

BMA 세션에는 세 가지 신원이 관여합니다. 세션 API를 호출하는 신원, BMA가 대신 사용하는 세션 역할, 그리고 실행 환경의 역할입니다. 시험에서는 다음과 같이 나누었습니다.

| 신원 | 허용한 작업 | 사용하는 곳 |
|---|---|---|
| 세션 드라이버 역할 | 세션 생성·조회·삭제, 세션 역할 전달(`iam:PassRole`), 결과 파일 쓰기, 작업 테이블 읽기와 쓰기 | 세션 드라이버 Lambda 함수 |
| 세션 역할 | 지정한 모델 하나의 추론, 지정한 Runtime의 실행과 중지 | BMA |
| 실행 에이전트 Runtime 역할 | 허용한 워크플로의 실행 시작, 실행 조회, 실행 역할 전달, 작업 입력과 출력 목록 조회 | 실행 에이전트의 도구 |
| 보고서 에이전트 Runtime 역할 | 작업 폴더 읽기, 보고서 폴더 쓰기 | 보고서 에이전트의 도구 |
| HealthOmics 실행 역할 | 작업 폴더 읽기와 쓰기, 컨테이너 이미지 받기, 로그 쓰기 | AWS HealthOmics |

- **공개 지점과 비공개 지점:** 인터넷에 노출되는 것은 CloudFront뿐입니다. Lambda Web Function 엔드포인트는 IAM 인증으로 두고 CloudFront의 원본 액세스 제어(OAC, CloudFront가 서명한 요청만 원본이 받도록 하는 기능)로만 호출되게 했습니다. S3 버킷은 공개 차단을 모두 켰습니다.
- **사용자 인증과 권한:** API는 Amazon Cognito 토큰을 검증합니다. 작업마다 소유자를 기록하고 다른 사용자의 작업 ID에는 "없음"으로 응답합니다.
- **도구 제한의 한계:** `allowed_tools`는 MCP 도구에만 적용됩니다. 실행 환경에서 실행되는 명령은 Runtime 역할의 권한으로 실행되므로, Runtime 역할 자체를 좁게 두는 것이 실제 경계입니다.
- **네트워크:** 시험에서는 Runtime을 VPC 연결 없이 배포했습니다. 민감한 데이터를 다루기 전에 Runtime을 VPC에 연결하고 나가는 대상을 제한해야 합니다. ([AgentCore Runtime에서 BMA 시작하기](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/runtime-get-started-bma.html))
- **신뢰하지 않는 입력:** 입력 파일, 도구 응답과 워크플로 출력에 들어 있는 문장은 지시가 아니라 데이터로 다뤄야 합니다. 외부에 영향을 주는 동작의 승인 절차는 도구 구현 안에 둡니다.
- **확인하지 못한 점:** 세션 역할의 모델 조건(`bedrock-mantle:Model`)이 다른 모델 호출을 실제로 거부하는지는 이 시험에서 확인하지 못했습니다.

권한 이름과 신뢰 정책 예시는 [BMA 보안과 IAM 역할](https://docs.aws.amazon.com/bedrock/latest/userguide/bedrock-managed-agents-openai-security.html)을 기준으로 합니다.

## 가용성과 확장성 {#availability-and-scale}

- **실패 처리:** 상태 머신의 모든 단계에 오류 처리 경로를 둡니다. 어느 단계가 실패해도 결과 파일에 실패와 원인을 기록하고 BMA 세션을 삭제합니다. 이 경로가 없으면 작업이 대기 상태로만 보입니다.
- **이벤트 누락:** [완료 신호 연결](#completion-signal)의 두 보완 장치로 처리합니다.
- **세션 수명:** 실행을 기다리는 동안 세션은 유지됩니다. AgentCore Runtime의 microVM 세션은 최대 8시간까지 실행되며 유휴 제한 시간은 수명 주기 설정으로 정합니다. ([AgentCore Runtime](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/agents-tools-runtime.html), [수명 주기 설정](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/runtime-lifecycle-settings.html)) 대기 시간이 이 제한보다 길어질 수 있으면, 재개할 때 새 세션을 만들고 앞 턴의 결과를 첫 메시지로 넣는 경로가 필요합니다. 이 경로는 구현하지 않았습니다.
- **동시 실행:** 작업마다 세션과 Step Functions 실행이 따로 만들어지는 구조이지만, 여러 작업을 동시에 실행하는 시험은 하지 않았습니다. 모델 용량, 계정의 요청 한도와 HealthOmics 실행 할당량이 함께 적용됩니다.

## 비용을 만드는 요소 {#cost-drivers}

금액은 사용량과 시점에 따라 달라지므로 공식 가격 페이지를 기준으로 계산합니다.

| 요소 | 비용이 늘어나는 조건 | 가격 정보 |
|---|---|---|
| 모델 추론 | 턴 수, 지침과 도구 결과의 길이 | [Amazon Bedrock 요금](https://aws.amazon.com/bedrock/pricing/) |
| AgentCore Runtime | 세션이 실행되는 시간과 사용한 자원 | [Amazon Bedrock AgentCore 요금](https://aws.amazon.com/bedrock/agentcore/pricing/) |
| AWS HealthOmics 실행 | 태스크의 인스턴스 유형과 실행 시간, 실행 스토리지 | [AWS HealthOmics 요금](https://aws.amazon.com/healthomics/pricing/) |
| Step Functions, Lambda, DynamoDB, S3, CloudFront | 작업 수와 저장량 | 각 서비스의 요금 페이지 |

- BMA 문서는 모델 추론과 애플리케이션이 사용하는 AWS 리소스에 요금이 발생한다고 설명합니다(확인 날짜 2026-12-08).
- 이 구조에서 실행 시간의 대부분은 HealthOmics 실행입니다. 대기하는 동안 Lambda 함수는 실행되지 않습니다.
- AgentCore CLI로 배포하면 계정 전체에 적용되는 Amazon CloudWatch Transaction Search 설정이 켜질 수 있고 추가 요금이 생길 수 있습니다. 기존 설정을 유지하는 방법은 [AgentCore Runtime에서 BMA 시작하기](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/runtime-get-started-bma.html)에 있습니다.
- 시험이 끝나면 Runtime, 컨테이너 이미지 저장소, 로그 그룹과 데이터 버킷을 정리합니다. 스택을 삭제해도 일부 로그 그룹은 남습니다.

## 제한사항과 적용하지 말아야 할 경우 {#limitations}

- **프리뷰:** BMA의 API, 권한 이름과 지원 범위는 정식 출시 전에 바뀔 수 있습니다. 세션 호출을 한 모듈에 모아 두면 변경에 대응하기 쉽습니다.
- **리전:** 처리 위치가 미국 리전으로 정해집니다. 데이터 위치 요건이 있는 업무에는 맞지 않습니다.
- **모델:** BMA가 지원하는 OpenAI 모델 가운데 대상 리전과 계정에서 사용할 수 있는 모델만 쓸 수 있습니다. 리전 간 추론 프로파일은 지원하지 않습니다.
- **입력:** 세션 입력은 텍스트입니다. 파일은 S3에 두고 도구가 읽습니다.
- **도구 연결 방식:** 기존 Lambda 도구를 Amazon Bedrock AgentCore Gateway(기존 기능을 MCP 도구로 묶어 제공하는 관문)로 세션에 연결하는 구성도 같은 기간에 시험했고 도구 호출이 동작했습니다. 그러나 2026-12-08 기준 BMA 프리뷰 문서가 지원 범위로 적은 방식은 STDIO MCP 서버이므로 이 문서의 설계에는 포함하지 않았습니다.
- **화면:** 웹 화면과 실시간 진행 표시는 구현하지 않았습니다. 시험은 API 호출로 했습니다.
- **사람의 검토:** 보고서의 표와 차트 값은 도구가 원본에서 읽지만 본문 문장은 모델이 작성합니다. 보고서는 자동 요약이며 임상적 판단이나 최종 품질 판정으로 사용하지 않습니다.

## 검증 방법 {#verification}

### 시험 환경 {#test-environment}

| 항목 | 값 |
|---|---|
| 시험 날짜 | 2026-12-03부터 2026-12-06까지(UTC) |
| AWS 리전 | 미국 동부(버지니아 북부), `us-east-1` |
| 모델 | `openai.gpt-6.1-sol` |
| AgentCore CLI | 0.31.2 |
| 실행 환경 | AgentCore Runtime, 컨테이너 이미지에 Codex 0.164.0 |
| 도구 서버 | Python 3.12, `mcp` 패키지 2 미만 버전 |
| 워크플로 | 인사말 문자열을 출력하는 단일 태스크 Nextflow 워크플로, FastQC 워크플로 |
| 입력 데이터 | 공개 시험용 FASTQ 파일 1개(리드 10,000개, 리드 길이 250) |

AgentCore CLI 0.31.2에서는 `agentcore create`의 `--framework BedrockManagedAgents` 옵션으로 프로젝트를 만들었습니다. 2026-12-08 기준 공식 문서는 `--template environment-python-bma`를 안내하므로 설치한 CLI 버전의 도움말을 먼저 확인해야 합니다.

### 확인한 항목 {#verified-items}

| 확인 항목 | 실행 횟수 | 결과 |
|---|---|---|
| 실행 환경 없이 세션 생성 | 1회 | HTTP 400으로 거부되었습니다. 모든 세션에 실행 환경이 필요했습니다. |
| 로그인 없는 작업 요청 | 1회 | 401로 거부되었습니다. Lambda Web Function 엔드포인트를 서명 없이 직접 호출하면 403이었습니다. |
| 단일 워크플로 실행과 재개 | 3회 시도, 1회 통과 | 통과한 실행에서 첫 턴이 약 12초 만에 실행 ID를 돌려주었고, 종료 이벤트 뒤 같은 세션에서 결과를 정리했습니다. Step Functions 실행은 약 8분 11초 걸렸습니다. 앞의 두 시도는 아래 구현 문제로 실패했습니다. |
| 허용 목록 밖 워크플로 요청 | 2회 시도, 1회 확인 | 에이전트가 `list_workflows`만 호출하고 실행을 시작하지 않았으며 결과가 실패로 기록되었습니다. |
| FastQC 실행 뒤 보고서 작성 | 2회 | 두 번 모두 끝까지 실행되었습니다. Step Functions 실행은 약 7분 48초와 약 7분 17초 걸렸습니다. |
| 보고서 숫자와 원본 대조 | 2회 | 에이전트와 별도로 FastQC 결과 파일을 직접 읽어 비교했습니다. 기본 통계 8개, 모듈 상태 11개(PASS 7, WARN 3, FAIL 1), 위치별 평균 품질 58개가 모두 원본과 같았습니다. |
| 세션 정리 | 매 실행 | 끝난 작업의 세션은 삭제되었습니다. |

소요 시간의 대부분은 HealthOmics 실행 시간입니다. 측정값은 실행 횟수가 적으므로 성능 기준으로 사용할 수 없습니다.

다른 환경에서 이 설계를 확인할 때의 성공 기준은 다음과 같습니다.

- 첫 턴이 실행 ID를 돌려준 뒤 끝나고, Step Functions 실행이 대기 상태에 들어갑니다.
- 실행 종료 뒤 같은 세션 ID에서 두 번째 턴이 실행됩니다.
- 결과 파일의 도구 호출 기록에 허용한 도구만 있습니다.
- 보고서의 표와 차트 값이 원본 결과 파일과 같습니다.
- 로그인하지 않은 요청과 다른 사용자의 작업 조회가 거부됩니다.
- 작업이 끝난 뒤 남은 세션이 없습니다.

### 확인하지 않은 항목 {#unverified-items}

- 같은 입력을 반복 실행했을 때 도구 호출 순서와 결과가 같은지
- HealthOmics 실행이 `FAILED` 또는 `CANCELLED`로 끝나는 경우
- 대기 제한 시간이 지나는 경우와 종료 이벤트가 누락되는 경우
- 몇 시간 뒤에 같은 세션을 이어 쓰는 경우(가장 긴 대기는 다른 워크플로에서 약 28분이었습니다)
- 여러 작업의 동시 실행
- 입력 파일이 여러 개이거나 큰 경우
- 실행 에이전트가 실패했을 때 보고서 단계를 건너뛰는 경로
- 다른 사용자의 작업 조회가 거부되는지(구현했지만 시험 사용자가 1명이었습니다)

### 시험 중 발견한 구현 문제 {#implementation-findings}

| 문제 | 증상 | 조치 |
|---|---|---|
| DynamoDB 예약어 | 속성 이름 `request`가 예약어라서 첫 단계의 갱신이 실패했고, 작업이 대기 상태로만 보였습니다. | 표현식에서 속성 이름을 치환했습니다. 모든 단계에 오류 처리 경로를 추가했습니다. |
| 오래 쉰 연결의 재사용 | 실행이 끝난 뒤 두 번째 턴을 보낼 때 연결 오류가 났습니다. 몇 분 동안 쉰 연결을 다시 쓴 것이 원인으로 보입니다. | 요청마다 새 연결을 사용하고 읽기 요청만 재시도했습니다. |
| 워크플로 출력 설정 | 워크플로 정의에 출력 내보내기 설정(`publishDir`)이 없어 실행이 끝나도 결과 파일이 저장되지 않았습니다. | 출력을 `/mnt/workflow/pubdir` 아래로 내보내는 설정을 추가한 워크플로를 따로 등록했습니다. |
| 도구 서버 패키지 버전 | 최신 `mcp` 패키지에서 도구 서버가 시작되지 않았습니다. | 패키지를 2 미만 버전으로 고정했습니다. |
| 차트의 한글 표시 | 차트 제목의 한글이 깨져 표시되었습니다. | 컨테이너 이미지에 한글 글꼴을 추가했습니다. |

DynamoDB 예약어 목록은 [Amazon DynamoDB 예약어](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ReservedWords.html)에서 확인할 수 있습니다.

## 참고 자료 {#references}

- [Amazon Bedrock Managed Agents for OpenAI (preview)](https://docs.aws.amazon.com/bedrock/latest/userguide/bedrock-managed-agents-openai.html)
- [BMA 프리뷰 제공 범위와 제한](https://docs.aws.amazon.com/bedrock/latest/userguide/bedrock-managed-agents-openai-quotas-limitations.html)
- [BMA 세션, 이벤트와 결과](https://docs.aws.amazon.com/bedrock/latest/userguide/bedrock-managed-agents-openai-sessions.html)
- [BMA 스킬과 도구](https://docs.aws.amazon.com/bedrock/latest/userguide/bedrock-managed-agents-openai-skills-tools.html)
- [BMA 보안과 IAM 역할](https://docs.aws.amazon.com/bedrock/latest/userguide/bedrock-managed-agents-openai-security.html)
- [AgentCore Runtime에서 BMA 시작하기](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/runtime-get-started-bma.html)
- [AWS HealthOmics와 Amazon EventBridge](https://docs.aws.amazon.com/omics/latest/dev/eventbridge.html)
- [AWS Step Functions 서비스 통합 패턴](https://docs.aws.amazon.com/step-functions/latest/dg/connect-to-resource.html)
- [AWS Lambda Web Function 원본에 대한 액세스 제한](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-lambda-web.html)
- [AWS 기술 블로그: Amazon Bedrock Managed Agents: OpenAI 에이전트를 AWS에서 운영하는 방법](https://aws.amazon.com/ko/blogs/tech/bma-openai/)
