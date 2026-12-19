import { PrismaClientKnownRequestError } from '@prisma/client/runtime/client';
import { load } from 'js-yaml';

import { Injectable, Logger } from '@nestjs/common';

import { RawCacheService } from '@common/raw-cache';
import { fail, ok, TResult } from '@common/types';
import { YAML_MERGE_SCHEMA } from '@common/utils';
import { rethrowXrayModeConflict } from '@common/xray-mode/xray-mode-conflict';
import { CACHE_KEYS, ERRORS, TSubscriptionTemplateType } from '@libs/contracts/constants';
import { RemnawaveInjectorSchema } from '@libs/contracts/models';

import {
    DEFAULT_TEMPLATE_CLASH,
    DEFAULT_TEMPLATE_MIHOMO,
    DEFAULT_TEMPLATE_SINGBOX,
    DEFAULT_TEMPLATE_STASH,
    DEFAULT_TEMPLATE_XRAY_JSON,
} from './constants';
import { ReorderSubscriptionTemplatesBodyDto } from './dtos';
import { SubscriptionTemplateEntity } from './entities/subscription-template.entity';
import { validateClientTemplate } from './generators/validate-client-template';
import { GeofilesService } from './geofiles/geofiles.service';
import {
    templateGeofilesEnabled,
    withTemplateGeofilePolicy,
} from './geofiles/template-geofile-policy';
import { XrayGeofileDelivery } from './geofiles/xray-geofile-delivery';
import { BaseTemplateResponseModel } from './models/base-template.response.model';
import { GetSubscriptionTemplatesResponseModel } from './models/get-templates.response.model';
import { SubscriptionTemplateRepository } from './repositories/subscription-template.repository';
import { blockingXrayTemplateWarnings, xrayTemplateWarnings } from './template-validation';

const DEFAULT_TEMPLATE_NAME = 'Default';

@Injectable()
export class SubscriptionTemplateService {
    private readonly logger = new Logger(SubscriptionTemplateService.name);
    private readonly templateLoads = new Map<string, Promise<Record<string, unknown>>>();

    constructor(
        private readonly subscriptionTemplateRepository: SubscriptionTemplateRepository,
        private readonly rawCacheService: RawCacheService,
        private readonly geofiles: GeofilesService,
    ) {}

    public async getAllTemplates(): Promise<TResult<GetSubscriptionTemplatesResponseModel>> {
        try {
            const templates = await this.subscriptionTemplateRepository.getAllTemplates(false);

            return ok(new GetSubscriptionTemplatesResponseModel(templates, templates.length));
        } catch (error) {
            this.logger.error(error);
            return fail(ERRORS.GET_ALL_SUBSCRIPTION_TEMPLATES_ERROR);
        }
    }

    public async getTemplateByUuid(uuid: string): Promise<TResult<BaseTemplateResponseModel>> {
        try {
            const template = await this.subscriptionTemplateRepository.findByUUID(uuid);

            if (!template) {
                return fail(ERRORS.SUBSCRIPTION_TEMPLATE_NOT_FOUND);
            }

            return ok(new BaseTemplateResponseModel(template));
        } catch (error) {
            this.logger.error(error);
            return fail(ERRORS.GET_SUBSCRIPTION_TEMPLATE_BY_UUID_ERROR);
        }
    }

    public async getRevisions(uuid: string) {
        try {
            if (!(await this.subscriptionTemplateRepository.findByUUID(uuid)))
                return fail(ERRORS.SUBSCRIPTION_TEMPLATE_NOT_FOUND);
            const revisions = await this.subscriptionTemplateRepository.getRevisions(uuid);
            return ok(
                revisions.map((revision) => ({
                    uuid: revision.uuid,
                    name: revision.name,
                    templateJson: revision.templateJson,
                    draftContent: revision.draftContent ?? null,
                    encodedTemplateYaml:
                        revision.templateYaml === null
                            ? null
                            : Buffer.from(revision.templateYaml, 'utf8').toString('base64'),
                    createdAt: revision.createdAt.toISOString(),
                })),
            );
        } catch (error) {
            this.logger.error(error);
            return fail(ERRORS.GET_SUBSCRIPTION_TEMPLATE_BY_UUID_ERROR);
        }
    }

    public async updateTemplate(
        uuid: string,
        name: string | undefined,
        templateJson: object | undefined,
        encodedTemplateYaml: string | undefined,
        draftContent?: string,
        geofilesEnabled?: boolean,
    ): Promise<TResult<BaseTemplateResponseModel>> {
        try {
            const template = await this.subscriptionTemplateRepository.findByUUID(uuid);

            if (!template) {
                return fail(ERRORS.SUBSCRIPTION_TEMPLATE_NOT_FOUND);
            }

            if (name && name === DEFAULT_TEMPLATE_NAME) {
                return fail(ERRORS.RESERVED_TEMPLATE_NAME);
            }

            const saveDraft = async (warnings: string[]) => {
                if (draftContent === undefined) return fail(ERRORS.INVALID_REMNAWAVE_INJECTOR);
                const saved = await this.subscriptionTemplateRepository.update({
                    uuid: template.uuid,
                    name: name ?? undefined,
                    draftContent,
                });
                if (name && name !== template.name)
                    await this.removeCachedTemplate(
                        template.uuid,
                        template.templateType,
                        template.name,
                    );
                const response = new BaseTemplateResponseModel(saved);
                response.validationWarnings = warnings.slice(0, 20);
                return ok(response);
            };

            const isYamlTemplate =
                template.templateType === 'MIHOMO' ||
                template.templateType === 'STASH' ||
                template.templateType === 'CLASH';

            const isJsonTemplate =
                template.templateType === 'XRAY_JSON' || template.templateType === 'SINGBOX';
            let validationWarnings: string[] = [];

            if (draftContent !== undefined) {
                if (
                    templateJson !== undefined ||
                    encodedTemplateYaml !== undefined ||
                    Buffer.byteLength(draftContent) > 8 * 1024 * 1024 ||
                    draftContent.includes('\0')
                )
                    return fail(ERRORS.UPDATE_SUBSCRIPTION_TEMPLATE_ERROR);
                let parsed: unknown;
                try {
                    parsed = isYamlTemplate
                        ? load(draftContent, {
                              schema: YAML_MERGE_SCHEMA,
                              maxAliases: 100,
                              maxTotalMergeKeys: 10000,
                          })
                        : JSON.parse(draftContent);
                } catch {
                    return await saveDraft([isYamlTemplate ? 'YAML' : 'JSON']);
                }
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
                    return await saveDraft(['root']);
                if (isYamlTemplate)
                    encodedTemplateYaml = Buffer.from(draftContent, 'utf8').toString('base64');
                else templateJson = parsed;
            }

            if (template.templateType === 'XRAY_JSON' && templateJson !== undefined) {
                if (
                    !templateJson ||
                    typeof templateJson !== 'object' ||
                    Array.isArray(templateJson)
                )
                    return await saveDraft(['root']);
                const config = templateJson as Record<string, unknown>;
                const warnings = xrayTemplateWarnings(config);
                if (blockingXrayTemplateWarnings(config, warnings).length)
                    return await saveDraft(warnings);
                validationWarnings = warnings.slice(0, 20);
            }

            if (isYamlTemplate && templateJson !== undefined) {
                return fail(ERRORS.TEMPLATE_JSON_NOT_ALLOWED_FOR_YAML_TEMPLATE);
            }

            if (isJsonTemplate && encodedTemplateYaml !== undefined) {
                return fail(ERRORS.TEMPLATE_YAML_NOT_ALLOWED_FOR_JSON_TEMPLATE);
            }

            if (encodedTemplateYaml !== undefined && templateJson !== undefined) {
                return fail(ERRORS.TEMPLATE_JSON_AND_YAML_CANNOT_BE_UPDATED_SIMULTANEOUSLY);
            }

            if (
                isJsonTemplate &&
                templateJson &&
                typeof templateJson === 'object' &&
                'remnawave' in templateJson
            ) {
                const result = await RemnawaveInjectorSchema.safeParseAsync(templateJson.remnawave);
                if (!result.success) {
                    return await saveDraft(
                        result.error.issues
                            .map((issue) => ['remnawave', ...issue.path].join('.'))
                            .slice(0, 20),
                    );
                }
                for (const injector of result.data?.injectHosts ?? []) {
                    if (
                        (injector.selector.type === 'remarkRegex' ||
                            injector.selector.type === 'tagRegex') &&
                        typeof injector.selector.pattern === 'string'
                    ) {
                        try {
                            new RegExp(injector.selector.pattern);
                        } catch (error: unknown) {
                            rethrowXrayModeConflict(error);
                            this.logger.error(
                                `Invalid regex pattern for injectHosts entry: ${injector.selector.pattern}, ${(error as Error).message}`,
                            );
                            return await saveDraft(['remnawave.injectHosts.selector.pattern']);
                        }
                    }

                    if (
                        !injector.tagPrefix &&
                        !injector.useHostRemarkAsTag &&
                        !injector.useHostTagAsTag
                    ) {
                        this.logger.error(
                            `At least one of tagPrefix, useHostRemarkAsTag, or useHostTagAsTag must be provided for injectHosts entry: ${JSON.stringify(injector)}`,
                        );
                        return await saveDraft(['remnawave.injectHosts.tagPrefix']);
                    }
                }
            }

            if (
                (isYamlTemplate && encodedTemplateYaml !== undefined) ||
                (template.templateType === 'SINGBOX' && templateJson !== undefined)
            ) {
                try {
                    validateClientTemplate(
                        isYamlTemplate
                            ? load(Buffer.from(encodedTemplateYaml!, 'base64').toString('utf8'), {
                                  schema: YAML_MERGE_SCHEMA,
                                  maxAliases: 100,
                                  maxTotalMergeKeys: 10000,
                              })
                            : templateJson,
                        template.templateType,
                    );
                } catch {
                    return await saveDraft(['remnawave.pool']);
                }
            }
            const update = () =>
                this.subscriptionTemplateRepository.update({
                    uuid: template.uuid,
                    name: name ?? undefined,
                    templateJson: templateJson ?? undefined,
                    geofilesEnabled,
                    draftContent:
                        templateJson !== undefined || encodedTemplateYaml !== undefined
                            ? null
                            : undefined,
                    templateYaml: encodedTemplateYaml
                        ? Buffer.from(encodedTemplateYaml, 'base64').toString('utf8')
                        : undefined,
                });
            const oldContent =
                JSON.stringify(template.templateJson) + (template.templateYaml ?? '');
            const nextContent =
                JSON.stringify(templateJson ?? template.templateJson) +
                (encodedTemplateYaml !== undefined
                    ? Buffer.from(encodedTemplateYaml, 'base64').toString('utf8')
                    : (template.templateYaml ?? ''));
            let invalidGeofiles = false;
            const onlyDisable =
                geofilesEnabled === false &&
                templateJson === undefined &&
                encodedTemplateYaml === undefined &&
                draftContent === undefined;
            const updatedTemplate =
                !onlyDisable &&
                (oldContent.includes('/geofiles/') ||
                    nextContent.includes('/geofiles/') ||
                    oldContent.includes('"geofiles"') ||
                    nextContent.includes('"geofiles"')) &&
                (await this.subscriptionTemplateRepository.isGeofilesSystemEnabled())
                    ? await this.geofiles.withReferenceLock(async () => {
                          try {
                              await this.geofiles.assertReferences(nextContent);
                              const source = isYamlTemplate
                                  ? load(
                                        encodedTemplateYaml !== undefined
                                            ? Buffer.from(encodedTemplateYaml, 'base64').toString(
                                                  'utf8',
                                              )
                                            : template.templateYaml!,
                                        {
                                            schema: YAML_MERGE_SCHEMA,
                                            maxAliases: 100,
                                            maxTotalMergeKeys: 10000,
                                        },
                                    )
                                  : (templateJson ?? template.templateJson);
                              await this.prepareClientTemplate(
                                  withTemplateGeofilePolicy(
                                      source as Record<string, unknown>,
                                      true,
                                  ),
                                  template.templateType,
                                  template.templateType === 'XRAY_JSON'
                                      ? new XrayGeofileDelivery('happ', 'remote')
                                      : undefined,
                                  true,
                              );
                          } catch (error) {
                              rethrowXrayModeConflict(error);
                              if (draftContent === undefined) throw error;
                              invalidGeofiles = true;
                              return template;
                          }
                          return update();
                      })
                    : await update();

            if (invalidGeofiles) return await saveDraft(['remnacust.geofiles']);

            await this.removeCachedTemplate(template.uuid, template.templateType, template.name);

            const response = new BaseTemplateResponseModel(updatedTemplate);
            if (validationWarnings.length) response.validationWarnings = validationWarnings;
            return ok(response);
        } catch (error) {
            rethrowXrayModeConflict(error);
            if (
                error instanceof Error &&
                ['GEOFILES_REQUIRE_BASE_JSON', 'GEOFILES_SYSTEM_DISABLED'].includes(error.message)
            )
                return fail(ERRORS.CONFIG_VALIDATION_ERROR.withMessage(error.message));
            this.logger.error(error);

            if (
                error instanceof PrismaClientKnownRequestError &&
                error.code === 'P2002' &&
                error.meta?.modelName === 'SubscriptionTemplate' &&
                Array.isArray(error.meta.target)
            ) {
                const fields = error.meta.target as string[];
                if (fields.includes('name')) {
                    return fail(ERRORS.TEMPLATE_NAME_ALREADY_EXISTS_FOR_THIS_TYPE);
                }
            }

            return fail(ERRORS.UPDATE_SUBSCRIPTION_TEMPLATE_ERROR);
        }
    }

    public async deleteTemplate(uuid: string): Promise<TResult<boolean>> {
        try {
            const template = await this.subscriptionTemplateRepository.findByUUID(uuid);

            if (!template) {
                return fail(ERRORS.SUBSCRIPTION_TEMPLATE_NOT_FOUND);
            }

            if (template.name === DEFAULT_TEMPLATE_NAME) {
                return fail(ERRORS.RESERVED_TEMPLATE_CANNOT_BE_DELETED);
            }

            await this.subscriptionTemplateRepository.deleteByUUID(uuid);

            await this.removeCachedTemplate(template.uuid, template.templateType, template.name);

            return ok(true);
        } catch (error) {
            rethrowXrayModeConflict(error);
            this.logger.error(error);
            return fail(ERRORS.DELETE_SUBSCRIPTION_TEMPLATE_ERROR);
        }
    }

    public async createTemplate(
        name: string,
        templateType: TSubscriptionTemplateType,
        sourceUuid?: string,
    ): Promise<TResult<BaseTemplateResponseModel>> {
        try {
            if (name === DEFAULT_TEMPLATE_NAME) {
                return fail(ERRORS.RESERVED_TEMPLATE_NAME);
            }

            if (templateType === 'XRAY_BASE64') {
                return fail(ERRORS.TEMPLATE_TYPE_NOT_ALLOWED);
            }

            const create = async () => {
                let templateJson = undefined;
                let templateYaml = undefined;
                switch (templateType) {
                    case 'CLASH':
                        templateYaml = DEFAULT_TEMPLATE_CLASH;
                        break;
                    case 'MIHOMO':
                        templateYaml = DEFAULT_TEMPLATE_MIHOMO;
                        break;
                    case 'STASH':
                        templateYaml = DEFAULT_TEMPLATE_STASH;
                        break;
                    case 'SINGBOX':
                        templateJson = DEFAULT_TEMPLATE_SINGBOX;
                        break;
                    case 'XRAY_JSON':
                        templateJson = DEFAULT_TEMPLATE_XRAY_JSON;
                        break;
                }

                const templateEntity = new SubscriptionTemplateEntity({
                    name,
                    templateType,
                    templateJson,
                    templateYaml,
                });

                if (sourceUuid) {
                    const source = await this.subscriptionTemplateRepository.findByUUID(sourceUuid);
                    if (!source) return fail(ERRORS.SUBSCRIPTION_TEMPLATE_NOT_FOUND);
                    if (source.templateType !== templateType)
                        return fail(ERRORS.TEMPLATE_TYPE_NOT_ALLOWED);
                    // Copies share library assets, but must not take over host assignments.
                    const unassign = (value: object | null) => {
                        const copy = structuredClone(value) as Record<string, any> | null;
                        if (copy?.remnawave) {
                            delete copy.remnawave.assignTo;
                            delete copy.remnawave.assignments;
                        }
                        return copy;
                    };
                    templateEntity.templateJson = unassign(source.templateJson);
                    templateEntity.templateYaml = source.templateYaml;
                    templateEntity.tags = [...source.tags];
                    templateEntity.draftContent = source.draftContent;
                    if (source.draftContent && templateType === 'XRAY_JSON') {
                        try {
                            templateEntity.draftContent = JSON.stringify(
                                unassign(JSON.parse(source.draftContent)),
                                null,
                                2,
                            );
                        } catch {
                            /* Invalid drafts stay editable and never replace the active config. */
                        }
                    }
                }

                const template = await this.subscriptionTemplateRepository.create(templateEntity);

                return ok(new BaseTemplateResponseModel(template));
            };
            return sourceUuid ? await this.geofiles.withReferenceLock(create) : await create();
        } catch (error) {
            rethrowXrayModeConflict(error);
            this.logger.error(error);

            if (
                error instanceof PrismaClientKnownRequestError &&
                error.code === 'P2002' &&
                error.meta?.modelName === 'SubscriptionTemplate' &&
                Array.isArray(error.meta.target)
            ) {
                const fields = error.meta.target as string[];
                if (fields.includes('name')) {
                    return fail(ERRORS.TEMPLATE_NAME_ALREADY_EXISTS_FOR_THIS_TYPE);
                }
            }

            return fail(ERRORS.CREATE_SUBSCRIPTION_TEMPLATE_ERROR);
        }
    }

    public async reorderSubscriptionTemplates(
        dto: ReorderSubscriptionTemplatesBodyDto,
    ): Promise<TResult<GetSubscriptionTemplatesResponseModel>> {
        try {
            await this.subscriptionTemplateRepository.reorderMany(dto.items);

            return await this.getAllTemplates();
        } catch (error) {
            this.logger.error(error);
            return fail(ERRORS.GENERIC_REORDER_ERROR);
        }
    }

    public async getJsonTemplateByType(templateType: TSubscriptionTemplateType): Promise<object> {
        try {
            const template =
                await this.subscriptionTemplateRepository.findFirstByTemplateType(templateType);

            if (!template || !template.templateJson) {
                throw new Error('Templates not found');
            }

            return template.templateJson;
        } catch (error) {
            this.logger.error(error);
            throw new Error('Failed to get template');
        }
    }

    public async getYamlTemplateByType(templateType: TSubscriptionTemplateType): Promise<string> {
        try {
            const template =
                await this.subscriptionTemplateRepository.findFirstByTemplateType(templateType);

            if (!template || !template.templateYaml) {
                throw new Error('Template not found');
            }

            return template.templateYaml;
        } catch (error) {
            this.logger.error(error);
            throw new Error('Failed to get template');
        }
    }

    public async getCachedTemplateByType(
        type: TSubscriptionTemplateType,
        name: string = DEFAULT_TEMPLATE_NAME,
        happ?: XrayGeofileDelivery,
        geofilesSystemEnabled = false,
        inlineRuleLimit?: number,
    ): Promise<object> {
        return this.prepareClientTemplate(
            await this.getCachedRawTemplateByType(type, name),
            type,
            happ,
            geofilesSystemEnabled,
            inlineRuleLimit,
        );
    }

    public async getCachedRawTemplateByType(
        type: TSubscriptionTemplateType,
        name: string = DEFAULT_TEMPLATE_NAME,
    ): Promise<Record<string, unknown>> {
        const cacheKey = CACHE_KEYS.SUBSCRIPTION_TEMPLATE(name, type);
        let cached: Record<string, unknown> | null = null;
        let generation: string | undefined;
        try {
            const snapshot =
                await this.rawCacheService.templateSnapshot<Record<string, unknown>>(cacheKey);
            cached = snapshot.value;
            generation = snapshot.generation;
        } catch {
            this.logger.warn('Subscription template cache read failed');
        }

        if (cached) return cached;

        const loadRaw = () => this.loadRawTemplate(type, name, cacheKey, generation);
        let pending: Promise<Record<string, unknown>>;
        if (generation) {
            const flightKey = JSON.stringify([cacheKey, generation]);
            const existing = this.templateLoads.get(flightKey);
            if (existing) pending = existing;
            else if (this.templateLoads.size < 128) {
                const tracked = loadRaw().finally(() => {
                    if (this.templateLoads.get(flightKey) === tracked)
                        this.templateLoads.delete(flightKey);
                });
                this.templateLoads.set(flightKey, tracked);
                pending = tracked;
            } else pending = loadRaw();
        } else pending = loadRaw();
        return pending;
    }

    private async loadRawTemplate(
        type: TSubscriptionTemplateType,
        name: string,
        cacheKey: string,
        generation?: string,
    ): Promise<Record<string, unknown>> {
        const template =
            await this.subscriptionTemplateRepository.getTemplateByNameAndTypeOrGetDefault(
                name,
                type,
            );

        if (!template) {
            this.logger.error(
                `Template not found: ${name} ${type}! Database modification detected. Restart Remnawave!`,
            );

            throw new Error('Template not found');
        }
        let templateContent: unknown | object | null = null;
        switch (template.templateType) {
            case 'MIHOMO':
            case 'STASH':
            case 'CLASH':
                templateContent = load(template.templateYaml!, {
                    schema: YAML_MERGE_SCHEMA,
                    maxAliases: 100,
                    maxTotalMergeKeys: 10000,
                });
                break;
            case 'SINGBOX':
            case 'XRAY_JSON':
                templateContent = template.templateJson;
                break;
        }

        if (!templateContent) {
            this.logger.error(
                `Template content is null: ${name} ${type}! Database modification detected. Restart Remnawave!`,
            );

            throw new Error('Template content is null');
        }

        templateContent = withTemplateGeofilePolicy(
            templateContent as Record<string, unknown>,
            template.geofilesEnabled === true,
        );

        try {
            if (generation)
                await this.rawCacheService.setTemplateSnapshot(
                    cacheKey,
                    generation,
                    templateContent,
                );
        } catch {
            this.logger.warn('Subscription template cache write failed');
        }

        return templateContent as Record<string, unknown>;
    }

    public async prepareClientTemplate(
        config: Record<string, unknown>,
        type: string,
        happ?: XrayGeofileDelivery,
        geofilesSystemEnabled = false,
        inlineRuleLimit?: number,
    ): Promise<object> {
        if (!config?.remnacust) return config;
        const enabled = geofilesSystemEnabled && templateGeofilesEnabled(config);
        if (enabled && happ?.deferTemplates) return config;
        if (!enabled) {
            const clean = structuredClone(config);
            delete clean.remnacust;
            return clean;
        }
        return this.geofiles.prepare(config, type, happ, undefined, inlineRuleLimit);
    }

    private async removeCachedTemplate(
        _uuid: string,
        _type: TSubscriptionTemplateType,
        _name: string = DEFAULT_TEMPLATE_NAME,
    ): Promise<void> {
        try {
            await this.rawCacheService.invalidateTemplateSnapshots();
            await this.rawCacheService.del(CACHE_KEYS.SUBSCRIPTION_SETTINGS);
        } catch {
            this.logger.warn('Template cache cleanup deferred');
        }
    }

    public async getTags(): Promise<TResult<string[]>> {
        try {
            const tags = await this.subscriptionTemplateRepository.findAllTags();

            return ok(tags);
        } catch (error) {
            this.logger.error(error);
            return fail(ERRORS.GET_ENTITY_TAGS_ERROR);
        }
    }

    public async setTags(uuid: string, tags: string[]): Promise<TResult<string[]>> {
        try {
            const updated = await this.subscriptionTemplateRepository.setTags(uuid, tags);

            return ok(updated);
        } catch (error) {
            rethrowXrayModeConflict(error);
            this.logger.error(error);
            return fail(ERRORS.SET_ENTITY_TAGS_ERROR);
        }
    }
}
