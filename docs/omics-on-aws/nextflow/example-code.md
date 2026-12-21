---
title: Example code
description: 'Omics on AWS: Example code 관련 기술 자료입니다.'
slug: /omics-on-aws/nextflow/example-code
keywords:
  - Example code
tags:
  - omics-on-aws
customProps:
  contentId: legacy-docs-omics-on-aws-nextflow-example-code
  locale: ko
  sourceLocale: ko
  publicationStatus: published
  translationStatus: source
  sectors:
    - healthcare-life-sciences
    - education-research
  audiences:
    - customer
    - builder
  contentType: reference
  level: intermediate
  awsServices:
    - AWS
  maintainers:
    - froguin
  lastReviewed: null
  legacyUnreviewed: true
---

# Example code

Python으로 Nextflow 작성하기

```python
import os
from textwrap import dedent

os.makedirs('workflows/nf/sample', exist_ok=True)

nf = dedent('''
nextflow.enable.dsl = 2

params.greeting = 'hello'
params.addressee = null

if (!params.addressee) exit 1, "required parameter 'addressee' missing"

process Greet {
    publishDir '/mnt/workflow/pubdir'
    input:
        val greeting
        val addressee
    
    output:
        path "output", emit: output_file
    
    script:
        """
        echo "${greeting} ${addressee}" | tee output
        """
}

workflow {
    Greet(params.greeting, params.addressee)
}

''').strip()

with open('workflows/nf/sample/main.nf', 'wt') as f:
    f.write(nf)
```
