import { CopyButton, Menu } from '@mantine/core'
import { GetSubscriptionTemplatesCommand } from '@remnawave/backend-contract'
import { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { PiCheck, PiCopy, PiPencil, PiTrashDuotone } from 'react-icons/pi'
import { TbTags } from 'react-icons/tb'
import { generatePath, useNavigate } from 'react-router'

import { showModal } from '@shared/_modals/show-modal'
import { ROUTES } from '@shared/constants'
import { WithDndSortable } from '@shared/hocs/with-dnd-sortable'
import { EntityCardShared } from '@shared/ui/entity-card'

import { TemplateGeofilesMenuItem, TemplateGeofilesStatus } from './template-geofiles-control'

interface IProps {
    disableReordering?: boolean
    handleDeleteTemplate: (templateUuid: string) => void
    isDragOverlay?: boolean
    template: GetSubscriptionTemplatesCommand.Response['response']['templates'][number]
    themeLogo: ReactNode
    allowGeofiles?: boolean
    showGeofiles?: boolean
}

export function TemplatesCardWidget(props: IProps) {
    const {
        disableReordering = false,
        template,
        themeLogo,
        allowGeofiles = false,
        showGeofiles = false,
        handleDeleteTemplate,
        isDragOverlay = false
    } = props

    const { t } = useTranslation()

    const navigate = useNavigate()

    const openTemplateEditor = () =>
        navigate(
            generatePath(ROUTES.DASHBOARD.TEMPLATES.TEMPLATE_EDITOR, {
                type: template.templateType,
                uuid: template.uuid
            })
        )

    return (
        <WithDndSortable
            disableReordering={disableReordering}
            dragHandlePosition="inline-end"
            id={template.uuid}
            isDragOverlay={isDragOverlay}
        >
            <EntityCardShared.Root
                isActive={template.name === 'Default'}
                onClick={openTemplateEditor}
            >
                <EntityCardShared.Header>
                    <EntityCardShared.Icon highlight={template.name === 'Default'}>
                        {themeLogo}
                    </EntityCardShared.Icon>
                    <EntityCardShared.Content tags={template.tags} title={template.name} />
                </EntityCardShared.Header>

                <EntityCardShared.Actions>
                    {showGeofiles && (
                        <TemplateGeofilesStatus
                            enabled={allowGeofiles && template.geofilesEnabled === true}
                            requiresJson={!allowGeofiles}
                        />
                    )}
                    <EntityCardShared.Menu>
                        {showGeofiles && (
                            <TemplateGeofilesMenuItem
                                template={template}
                                allowEnable={allowGeofiles}
                                inactive={isDragOverlay}
                            />
                        )}
                        {showGeofiles && <Menu.Divider />}
                        <Menu.Item
                            leftSection={<PiCopy size={18} />}
                            onClick={(event) => {
                                event.stopPropagation()
                                showModal('createModal', {
                                    createFrom: 'template',
                                    contentOptions: {
                                        navigate,
                                        templateType: template.templateType,
                                        sourceTemplate: { uuid: template.uuid, name: template.name }
                                    }
                                })
                            }}
                        >
                            {t('template-copy.action')}
                        </Menu.Item>
                        <CopyButton timeout={2000} value={template.uuid}>
                            {({ copied, copy }) => (
                                <Menu.Item
                                    color={copied ? 'teal' : undefined}
                                    leftSection={
                                        copied ? <PiCheck size={18} /> : <PiCopy size={18} />
                                    }
                                    onClick={copy}
                                >
                                    {t('common.action.copy-uuid')}
                                </Menu.Item>
                            )}
                        </CopyButton>

                        <Menu.Item
                            disabled={template.name === 'Default'}
                            leftSection={<PiPencil size={18} />}
                            onClick={() => {
                                showModal('renameModal', {
                                    renameFrom: 'template',
                                    name: template.name,
                                    uuid: template.uuid
                                })
                            }}
                        >
                            {t('common.action.rename')}
                        </Menu.Item>

                        <Menu.Item
                            leftSection={<TbTags size={18} />}

                            onClick={() => {
                                showModal('editTagsModal', {
                                    editTagsFrom: 'template',

                                    tags: template.tags,

                                    uuid: template.uuid
                                })
                            }}
                        >
                            {t('common.field.tags')}
                        </Menu.Item>

                        <Menu.Item
                            color="red"
                            disabled={template.name === 'Default'}
                            leftSection={<PiTrashDuotone size={18} />}
                            onClick={(e) => {
                                e.stopPropagation()
                                handleDeleteTemplate(template.uuid)
                            }}
                        >
                            {t('common.action.delete')}
                        </Menu.Item>
                    </EntityCardShared.Menu>
                </EntityCardShared.Actions>
            </EntityCardShared.Root>
        </WithDndSortable>
    )
}
