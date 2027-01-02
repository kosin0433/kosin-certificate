# 가져온 라이브러리

| 파일 | 출처 | 사용 조건 |
|---|---|---|
| pdf-lib.min.js | npm `pdf-lib` 1.17.1 | MIT |
| fontkit.umd.min.js | npm `@pdf-lib/fontkit` 1.1.1, 아래처럼 한 곳 고침 | MIT |
| pdf.min.mjs, pdf.worker.min.mjs | npm `pdfjs-dist` 4.10.38 (legacy, 발급한 PDF를 화면에 보이기) | Apache-2.0 (pdfjs.LICENSE) |
| xlsx.full.min.js | npm `@e965/xlsx` 0.20.3 (SheetJS) | Apache-2.0 |
| ../fonts/NanumGothic*.ttf | npm `@expo-google-fonts/nanum-gothic` (나눔고딕) | OFL 1.1 |
| ../fonts/PretendardVariable.woff2 | npm `pretendard` 1.3.9 (화면 글꼴) | OFL 1.1 |

fontkit은 `_addGlyph`에서 글자 자료의 길이를 4의 배수로 맞추도록 고쳤습니다.
고치지 않으면 길이가 홀수인 글자 뒤로 위치가 어긋나 PDF에서 글자가 빠집니다.
새 판으로 바꿀 때는 같은 수정이 필요한지 `tests`로 확인하세요.
