import { useRouter } from '@tarojs/taro';
import PageTransition from '../../components/PageTransition';
import ServiceDetailContent from '../../components/ServiceDetail';

export default function Detail() {
  const { params } = useRouter();
  const id = params?.id || '';
  return <PageTransition className="detail-route"><ServiceDetailContent key={id} id={id} /></PageTransition>;
}
