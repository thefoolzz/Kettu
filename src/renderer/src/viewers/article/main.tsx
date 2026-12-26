import './article.css'
import './platforms.css'
import { mount } from '../common/mount'
import { ArticleViewer } from './article-viewer'

mount((config, view) => <ArticleViewer config={config} view={view} />)
