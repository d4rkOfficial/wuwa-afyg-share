// ── encore.moe 原始数据类型 ───────────────────────────────────────────────
// 仅描述适配器实际读取的字段；完整响应包含更多游戏资源字段。

export interface EncoreNamedRef {
    Id?: number
    Name?: string
    Icon?: string
}

export interface EncoreCharacterListItem {
    Id: number
    Name: string
    QualityId: number
    Element?: EncoreNamedRef
    RoleHeadIcon?: string
    WeaponType?: EncoreNamedRef
}

export interface EncoreWeaponListItem {
    Id: number
    Name: string
    Icon?: string
    Type: number
    QualityId: number
    TypeName?: string
}

export interface EncoreFetter {
    Id?: number
    Key?: number
    Name?: string
    EffectDescription?: string
}

export interface EncoreFetterGroup {
    Id?: number
    Name?: string
    Icon?: string
    Fetters?: EncoreFetter[]
}

export interface EncoreEchoListItem {
    Id: number
    Name: string
    Rarity: number
    PhantomType?: number
    Icon?: string
    Element?: EncoreNamedRef
    FetterGroups?: EncoreFetterGroup[]
}

export interface EncoreDamageEntry {
    EntryNumber?: number
    Type?: string
    DmgType?: string
    PropertyName?: string
    RateLv?: string[]
}

export interface EncoreSkillAttribute {
    attributeId?: number
    attributeName?: string
    values?: string[]
    Description?: string
}

export interface EncoreSkill {
    SkillId?: number
    SkillType?: string
    SkillName?: string
    SkillDescribe?: string
    SkillAttributes?: EncoreSkillAttribute[]
    DamageList?: EncoreDamageEntry[]
}

export interface EncorePropertyGrowth {
    level?: number
    Level?: number
    value?: number | string
    Value?: string
}

export interface EncoreProperty {
    Name?: string
    BaseValue?: number
    GrowthValues?: EncorePropertyGrowth[]
}

export interface EncoreTag {
    TagName?: string
    TagDesc?: string
    TagNameColor?: string
    TagIcon?: string
}

export interface EncoreSkillTreeNode {
    Id?: number
    PropertyNodeTitle?: string
    PropertyNodeDescribe?: string
}

export interface EncoreResonantChain {
    Id?: number
    GroupIndex?: number
    NodeName?: string
    AttributesDescription?: string
    AttributesDescriptionParams?: string[]
}

export interface EncoreCharacterDetail {
    Id: number
    QualityId: number
    ElementId?: number
    ElementName?: string
    WeaponType?: number
    WeaponTypeName?: string
    RoleHeadIcon?: string
    RolePortrait?: string
    Tags?: EncoreTag[]
    Properties?: EncoreProperty[]
    Skills?: EncoreSkill[]
    SkillTree?: EncoreSkillTreeNode[]
    ResonantChain?: EncoreResonantChain[]
}

export interface EncoreWeaponDetail {
    ItemId: number
    WeaponName?: string
    QualityId: number
    WeaponType?: number
    WeaponTypeName?: string
    ResonName?: string
    Desc?: string
    Icon?: string
    Properties?: EncoreProperty[]
}

export interface EncoreEchoSkill {
    DescriptionEx?: string
    DamageList?: EncoreDamageEntry[]
}

export interface EncoreEchoFetterGroupDetail {
    Group?: {
        Id?: number
        FetterGroupName?: string
    }
}

export interface EncoreFetterDetail {
    EffectDescriptions?: string[]
    EffectKeys?: number[]
}

export interface EncoreEchoDetail {
    ItemId?: number
    MonsterId?: number
    MonsterName?: string
    Rarity?: number
    Element?: EncoreNamedRef
    FetterGroupDetails?: EncoreEchoFetterGroupDetail[]
    FetterDetails?: Record<string, EncoreFetterDetail>
    Skill?: EncoreEchoSkill
}
