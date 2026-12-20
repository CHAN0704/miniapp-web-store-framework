import { Form, Input } from 'antd';
import ImageField from './ImageField';
import { DEFAULT_IMAGE_DISPLAY, type ImageDisplayMeta } from '../utils/image-display';

/** Register display metadata alongside the legacy image URL, preserving existing products. */
export default function ServiceImageField({ index, onDirty }: { index: number; onDirty: () => void }) {
  const form = Form.useFormInstance();
  const path = ['caseStudies', index, 'imageDisplay'];
  const display = Form.useWatch(path, form) as ImageDisplayMeta | undefined;
  return <>
    <Form.Item name={[index, 'imageDisplay']} hidden><Input /></Form.Item>
    <Form.Item name={[index, 'image']} label="作品图片">
      <ImageField display={display || { ...DEFAULT_IMAGE_DISPLAY, displayMode: 'contain' }}
        onDisplayChange={next => { form.setFieldValue(path, next); onDirty(); }} />
    </Form.Item>
  </>;
}
