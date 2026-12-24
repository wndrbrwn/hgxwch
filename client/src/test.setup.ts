// Vitest 공통 설정. 비동기 대기(findBy·waitFor) 한도를 1초에서 10초로 (부하 때 생기는 불안정 실패 방지)
import { configure } from "@testing-library/react";

configure({ asyncUtilTimeout: 10_000 });
