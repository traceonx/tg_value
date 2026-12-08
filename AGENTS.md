# 项目开发与测试规范（AGENTS.md）

本文件用于记录本仓库在日常开发、AI 协作与提交前验证时的关键约束，避免常见踩坑导致 GitHub Actions 失败。

## 1. 前端国际化（i18n）强制检查（高频 CI 失败点）

- **禁止硬编码中文可见文案**：在 `frontend/src/App.tsx` 与 `frontend/src/components/` 下的所有生产源码（`.ts` / `.tsx`）中，**严禁**出现硬编码中文文案——包括但不限于 `isEn ? "..." : "中文"` 三元表达式、`placeholder`、`aria-label`、按钮文字、空状态提示和错误兜底提示。
- **统一走语言包**：所有面向用户的可见文案必须成对添加到：
  - `frontend/src/locales/zh.json`
  - `frontend/src/locales/en.json`
  并在组件中通过 `useTranslation()` 的 `t("...")`（或 `tr("...")`）读取。
- **自动拦截规则**：`frontend/src/i18n/hardcodedVisibleCopy.test.ts` 会在 `npm test` 及 GitHub Actions 阶段扫描上述目录中的中文字符，一旦漏做国际化就会直接导致测试与构建失败。

## 2. 每次改动完成后的测试提醒清单

每次完成功能开发或修复后，提交前请按顺序执行并确认以下检查项全部通过：

1. **前端国际化与单元测试**（必跑，重点防漏 i18n）：
   ```bash
   cd frontend
   npm test
   npm run build
   ```
   若只想快速复检硬编码中文问题，可单独运行：
   ```bash
   cd frontend
   npx tsx --tsconfig tsconfig.app.json --test src/i18n/hardcodedVisibleCopy.test.ts
   ```
2. **后端类型检查、单元测试与构建**（涉及后端改动时必跑）：
   ```bash
   cd backend
   npm run typecheck
   npm test
   npm run build
   ```
3. **后端构建产物同步**：如果修改了 `backend/src/`，执行 `npm run build` 后请确认 `backend/dist/index.js` 已随改动同步更新（本仓库会追踪提交该文件）。
