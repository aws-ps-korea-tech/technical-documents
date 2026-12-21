# 보안 정책

이 저장소는 AWS 공공부문 고객과 파트너를 위한 공개 기술 자료입니다. 저장소의 모든 파일과 Git 이력은 공개됩니다.

## 신고 대상

다음을 발견하면 신고해 주세요.

- 문서, 이미지, 설정, 스크립트에 포함된 실제 자격 증명, 계정 ID, 리소스 ID, 고객 정보, 내부 정보
- 문서의 예제 때문에 독자가 안전하지 않은 구성(과도한 권한, 공개된 버킷, 장기 자격 증명 사용 등)을 만들 수 있는 경우
- 이 저장소의 빌드, 배포 설정(GitHub Actions, CloudFront, CodePipeline)에 있는 취약점

## 신고 방법

공개 이슈에 민감한 내용을 적지 마세요. 이슈 본문과 댓글도 모두 공개됩니다.

1. 이 저장소의 **Security** 탭에서 **Report a vulnerability**(비공개 보안 신고)를 사용합니다.
2. 비공개 신고 기능을 사용할 수 없으면, 값은 적지 않고 "민감한 정보를 발견했으니 비공개로 연락하고 싶다"는 내용만 이슈로 남겨 저장소 관리자에게 알려 주세요.

신고에는 파일 경로와 줄 번호, 발견한 내용의 종류를 적어 주세요. 실제 비밀 값은 복사하지 마세요.

## 실제 자격 증명이 노출된 경우

노출된 자격 증명은 즉시 폐기하거나 교체해야 합니다. 새 커밋으로 지워도 Git 이력에는 원래 값이 남습니다. 이력 정리는 저장소 관리자가 별도로 판단합니다.

## AWS 서비스 자체의 취약점

AWS 서비스에서 발견한 취약점은 이 저장소가 아니라 [AWS 취약점 신고 페이지](https://aws.amazon.com/security/vulnerability-reporting/)로 신고해 주세요.

---

# Security policy (English)

This repository publishes public technical documents for AWS public sector customers and partners. All files and Git history are public.

Report real credentials, account or resource identifiers, customer data, or unsafe example configurations. Do not post sensitive details in a public issue. Use **Security > Report a vulnerability** on this repository. If private reporting is unavailable, open an issue that says you found sensitive information and want to contact a maintainer privately, without including the value. Revoke any exposed credential immediately. Report vulnerabilities in AWS services themselves through the [AWS vulnerability reporting page](https://aws.amazon.com/security/vulnerability-reporting/).
