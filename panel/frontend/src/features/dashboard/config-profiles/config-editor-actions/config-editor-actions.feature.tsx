import { ActionIcon, Button, CopyButton, Group, Menu, Text } from '@mantine/core'
import { useClipboard, useDisclosure } from '@mantine/hooks'
import { modals } from '@mantine/modals'
import { notifications } from '@mantine/notifications'
import { UpdateConfigProfileCommand } from '@remnawave/backend-contract'
import { KeypairGeneratorWidget } from '@widgets/dashboard/config-profiles/keypair-generator/keypair-generator.widget'
import consola from 'consola/browser'
import { stripComments } from 'jsonc-parser'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { PiCheck, PiCheckSquareOffset, PiCopy, PiFloppyDisk } from 'react-icons/pi'
import {
    TbClipboardCopy,
    TbClipboardText,
    TbCut,
    TbDownload,
    TbMenuDeep,
    TbSelectAll,
    TbTools
} from 'react-icons/tb'

import { queryClient } from '@shared/api'
import { QueryKeys, useUpdateConfigProfile } from '@shared/api/hooks'
import { useIsMobile } from '@shared/hooks'
import { useDownloadTemplate } from '@shared/ui/load-templates/use-download-template'
import { BaseOverlayHeader } from '@shared/ui/overlays/base-overlay-header'

import classes from './config-editor-actions.module.css'
import { Props } from './interfaces'

export function ConfigEditorActionsFeature(props: Props) {
    const {
        editorRef,
        isConfigValid,
        validationMessage,
        setResult,
        setIsConfigValid,
        configProfile,
        setHasUnsavedChanges,
        setOriginalValue
    } = props
    const { t } = useTranslation()

    const isMobile = useIsMobile()
    const clipboard = useClipboard({ timeout: 500 })

    const [opened, handlers] = useDisclosure(false)
    const submittedValue = useRef<string | null>(null)

    const { mutate: updateConfig, isPending: isUpdating } = useUpdateConfigProfile({
        mutationFns: {
            onSuccess: async (
                updatedConfigProfile: UpdateConfigProfileCommand.Response['response']
            ) => {
                const newValue = JSON.stringify(updatedConfigProfile.config, null, 2)
                await queryClient.cancelQueries({
                    queryKey: QueryKeys.configProfiles.getConfigProfile({
                        uuid: configProfile.uuid
                    }).queryKey
                })
                await props.onSaved?.(newValue, submittedValue.current ?? newValue)
                await queryClient.refetchQueries({
                    queryKey: QueryKeys.configProfiles.getConfigProfiles.queryKey
                })
                await queryClient.invalidateQueries({
                    queryKey: ['config-profile-revisions', configProfile.uuid]
                })

                let changedSinceSave = false
                if (editorRef.current) {
                    const instance = editorRef.current
                    changedSinceSave = instance.getValue() !== submittedValue.current

                    if (!changedSinceSave && instance.getValue() !== newValue) {
                        const viewState = instance.saveViewState()

                        instance.setValue(newValue)
                        instance.restoreViewState(viewState)
                    }

                    setOriginalValue(newValue)
                }

                await queryClient.setQueryData(
                    QueryKeys.configProfiles.getConfigProfile({
                        uuid: configProfile.uuid
                    }).queryKey,
                    updatedConfigProfile
                )

                setHasUnsavedChanges(changedSinceSave)
            },
            onError: (error) => {
                setIsConfigValid(false)
                setResult(error.message)
            }
        }
    })

    const { openDownloadModal } = useDownloadTemplate({
        editorType: 'XRAY_CORE',
        templateType: 'XRAY_JSON',
        editorRef
    })

    const handleSave = (confirmed = false) => {
        if (!editorRef.current) return

        const currentValue = editorRef.current.getValue()

        let config: UpdateConfigProfileCommand.RequestBody['config']
        try {
            config = JSON.parse(confirmed ? stripComments(currentValue, ' ') : currentValue)
        } catch (error) {
            consola.error(error)
            notifications.show({
                color: 'red',
                message: t('config-editor-actions.feature.failed-to-save-invalid-json'),
                title: t('common.message.error')
            })
            return
        }

        if (currentValue) {
            submittedValue.current = currentValue
            updateConfig({
                variables: {
                    uuid: configProfile.uuid,
                    config
                }
            })
        }
    }

    const requestSave = () => {
        if (isConfigValid) {
            handleSave()
            return
        }
        modals.openConfirmModal({
            title: t('common.action.confirm-action'),
            children: (
                <>
                    <Text>{t('config-editor-actions.feature.save-anyway-description')}</Text>
                    {validationMessage && (
                        <Text mt="sm" size="sm" style={{ overflowWrap: 'anywhere' }}>
                            {validationMessage}
                        </Text>
                    )}
                </>
            ),
            centered: true,
            labels: { confirm: t('config-editor-actions.feature.save-anyway'), cancel: t('common.action.cancel') },
            confirmProps: { color: 'red', variant: 'soft' },
            onConfirm: () => handleSave(true)
        })
    }

    const handleCopyConfig = () => {
        if (!editorRef.current) return

        const currentValue = editorRef.current.getValue()
        clipboard.copy(currentValue)
    }

    const handleSelectAll = () => {
        if (!editorRef.current) return

        const model = editorRef.current.getModel()
        if (!model) return

        editorRef.current.setSelection({
            startLineNumber: 1,
            startColumn: 1,
            endLineNumber: model.getLineCount(),
            endColumn: model.getLineMaxColumn(model.getLineCount())
        })
    }

    const handleCut = () => {
        if (!editorRef.current) return

        const selection = editorRef.current.getSelection()
        const model = editorRef.current.getModel()
        if (!selection || !model) return

        const selectedText = model.getValueInRange(selection)
        clipboard.copy(selectedText)

        editorRef.current.executeEdits('', [{ range: selection, text: '' }])
    }

    const handlePaste = () => {
        if (!editorRef.current) return

        const position = editorRef.current.getPosition()
        if (!position) return

        navigator.clipboard.readText().then((text) => {
            if (!editorRef.current) return
            editorRef.current.executeEdits('', [
                {
                    range: {
                        startLineNumber: position.lineNumber,
                        startColumn: position.column,
                        endLineNumber: position.lineNumber,
                        endColumn: position.column
                    },
                    text
                }
            ])
        })
    }

    const formatDocument = () => {
        if (!editorRef.current) return

        editorRef.current.getAction('editor.action.formatDocument')?.run()
    }

    return (
        <Group grow={isMobile} preventGrowOverflow={false} wrap="wrap">
            <Button
                disabled={isUpdating}
                leftSection={<PiFloppyDisk size={16} />}
                loading={isUpdating}
                onClick={requestSave}
                variant="soft"
            >
                {t('common.action.save')}
            </Button>

            <Group gap={0} wrap="nowrap">
                <Menu
                    onClose={() => handlers.close()}
                    onOpen={() => handlers.open()}
                    radius="sm"
                    shadow="md"
                    trigger="click-hover"
                    withinPortal
                >
                    <Menu.Target>
                        <ActionIcon
                            className={classes.actionIconLeft}
                            size={36}
                            variant={opened ? 'outline' : 'default'}
                        >
                            <TbMenuDeep size={20} />
                        </ActionIcon>
                    </Menu.Target>

                    <Menu.Dropdown>
                        <CopyButton timeout={2000} value={configProfile.uuid}>
                            {({ copied, copy }) => (
                                <Menu.Item
                                    color={copied ? 'teal' : undefined}
                                    leftSection={
                                        copied ? <PiCheck size={14} /> : <PiCopy size={14} />
                                    }
                                    onClick={copy}
                                >
                                    {t('common.action.copy-uuid')}
                                </Menu.Item>
                            )}
                        </CopyButton>

                        <Menu.Item
                            color={clipboard.copied ? 'teal' : undefined}
                            leftSection={<TbClipboardCopy size={14} />}
                            onClick={handleCopyConfig}
                        >
                            {t('config-editor-actions.feature.copy-all-content')}
                        </Menu.Item>

                        <Menu.Item
                            leftSection={<TbSelectAll size={14} />}
                            onClick={handleSelectAll}
                        >
                            {t('common.action.select-all')}
                        </Menu.Item>

                        <Menu.Item leftSection={<TbCut size={14} />} onClick={handleCut}>
                            {t('config-editor-actions.feature.cut-selection')}
                        </Menu.Item>

                        <Menu.Item
                            leftSection={<TbClipboardText size={14} />}
                            onClick={handlePaste}
                        >
                            {t('config-editor-actions.feature.paste-from-clipboard')}
                        </Menu.Item>

                        <Menu.Divider />

                        <Menu.Item
                            leftSection={<TbTools size={14} />}
                            onClick={() => {
                                modals.open({
                                    title: (
                                        <BaseOverlayHeader
                                            iconColor="teal"
                                            IconComponent={TbTools}
                                            iconVariant="soft"
                                            title={t('config-editor-actions.feature.tools')}
                                        />
                                    ),
                                    centered: true,
                                    children: <KeypairGeneratorWidget />
                                })
                            }}
                        >
                            {t('config-editor-actions.feature.generate-keypair')}
                        </Menu.Item>

                        <Menu.Item
                            leftSection={<TbDownload size={14} />}
                            onClick={openDownloadModal}
                        >
                            {t('common.action.load-from-github')}
                        </Menu.Item>
                    </Menu.Dropdown>
                </Menu>

                <Button
                    className={classes.centeredButton}
                    leftSection={<PiCheckSquareOffset size={16} />}
                    onClick={formatDocument}
                    variant="default"
                >
                    {t('config-editor-actions.feature.format')}
                </Button>
            </Group>
        </Group>
    )
}
