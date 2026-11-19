# Skills

个人 Skills 仓库 —— 集中存放所有可复用的 WorkBuddy / Agent 技能（Skills）。

## 目录结构

```
skills/
├── README.md           仓库说明
├── .gitignore          Git 忽略规则
└── skills/
    ├── README.md        目录说明与 Skill 登记表
    ├── _template/       新建 Skill 的模板
    │   └── SKILL.md
    └── <skill-name>/    每个 Skill 一个目录
        └── SKILL.md     Skill 定义（必需，含 frontmatter）
```

## 什么是 Skill

Skill 是一个包含 `SKILL.md` 的目录，用于给 Agent 扩展专门的知识、流程或工具用法。
每个 Skill 的核心文件是 `SKILL.md`，以 YAML frontmatter 声明 `name` 和 `description`。

## 如何新增一个 Skill

1. 复制 `skills/_template` 为 `skills/<skill-name>`；
2. 编辑 `skills/<skill-name>/SKILL.md`，填写 `name`、`description` 与正文；
3. 在 `skills/README.md` 的登记表中记录该 Skill；
4. 提交并推送。

## Skill 清单

| Skill | 说明 |
|-------|------|
| （暂无） | 新增 Skill 后请在此登记 |