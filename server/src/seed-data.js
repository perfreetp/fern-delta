// 展厅 / 点位 / 三语讲解词 / 演示账号种子数据
// 时间均在 seed 时基于当前时间动态生成，便于演示“离线补发 + 原提交时间”和“超过 24 小时”。

export const LANGS = [
  { code: 'zh', name: '中文', short: '中' },
  { code: 'en', name: 'English', short: 'EN' },
  { code: 'ja', name: '日本語', short: '日' },
];

export const SEED_USERS = [
  { username: 'guide', password: 'guide123', name: '林晓', role: 'guide' },
  { username: 'guide2', password: 'guide123', name: '王悦', role: 'guide' },
  { username: 'reviewer', password: 'review123', name: '陈砚', role: 'reviewer' },
];

export const SEED_HALLS = [
  { code: 'H01', name: '序厅', sort: 1 },
  { code: 'H02', name: '古代文明厅', sort: 2 },
  { code: 'H03', name: '近代风云厅', sort: 3 },
  { code: 'H04', name: '科技未来厅', sort: 4 },
];

// 每个点位按语言给出 title / body；body 中 \n 表示分段。
export const SEED_POINTS = [
  {
    code: 'P-101',
    hallCode: 'H01',
    contents: {
      zh: {
        title: '序厅主题浮雕《文明长河》',
        body:
          '各位观众，欢迎来到展厅序厅。您面前的这组大型浮雕名为《文明长河》，全长 36 米，以一条蜿蜒的河流为视觉主线，串联起从远古火种到数字时代的重要文明节点。\n请大家注意浮雕中段：先民耕作、青铜铸造、丝绸之路与航海船队依次展开，象征文明在交流与传承中不断向前。浮雕采用青石与铜复合工艺，在灯光下会呈现明暗流动的效果。\n讲解提示：开场时请引导观众后退两步以获得完整视角，停留约 90 秒，再进入古代文明厅。',
      },
      en: {
        title: 'Prologue Relief: The Long River of Civilization',
        body:
          'Welcome to the Prologue Hall. The large relief before you is titled The Long River of Civilization, 36 metres long. A winding river carries the story from the first use of fire to the digital age.\nNotice the middle section: farming, bronze casting, the Silk Road and sailing fleets unfold in sequence, symbolizing a civilization shaped by exchange and continuity. The relief combines bluestone and bronze; under the lighting its surface seems to flow.\nGuide tip: ask visitors to step back for the full view, allow about 90 seconds, then lead them into the Ancient Civilizations Hall.',
      },
      ja: {
        title: '序厅テーマレリーフ『文明の長河』',
        body:
          '序厅へようこそ。目の前の大型レリーフは『文明の長河』、全長36メートルです。蛇行する川を視覚の主线に、远古の火からデジタル時代までの文明の節目が連ねられています。\n中ほどでは農耕、青銅鋳造、シルクロード、航海船隊が順に展開し、交流と継承によって文明が前へ進む様子を象徴しています。青石と銅の複合技法で、照明の下では表面が流れるように見えます。\n解説ヒント：まず全体を見渡せるよう二歩下がってもらい、約90秒間滞在してから古代文明ホールへ進みましょう。',
      },
    },
  },
  {
    code: 'P-102',
    hallCode: 'H01',
    contents: {
      zh: {
        title: '沉浸式环幕影片《千年一瞬》',
        body:
          '您现在站在 270 度环幕影院中。影片《千年一瞬》时长 6 分 30 秒，以四季更迭为线索，展现这座城市一千年来的城址变迁与日常烟火。\n影片采用 8K 投影与空间声场。每场开场前，请提醒观众扶稳栏杆，并照看好身边的长者与儿童。画面中的古城墙、码头与灯会场景，均依据考古资料与老照片复原。\n讲解提示：影片结束、灯光渐亮时，可用一句话点题：“历史不是远处的标本，而是我们脚下的街道。”随后引导观众前往古代文明厅。',
      },
      en: {
        title: 'Immersive 270° Film: A Thousand Years in a Moment',
        body:
          'You are now inside the 270-degree panoramic cinema. The film A Thousand Years in a Moment runs 6 minutes 30 seconds. Through the changing seasons it traces a thousand years of the city’s shifting walls and everyday life.\nThe film uses 8K projection and spatial sound. Before each screening, remind visitors to hold the handrails and to look after elderly guests and children. The ancient city wall, docks and lantern-festival scenes are reconstructed from archaeological evidence and old photographs.\nGuide tip: as the lights rise, close with one line — “History is not a specimen in the distance; it is the street beneath our feet.” Then lead the group to the Ancient Civilizations Hall.',
      },
      ja: {
        title: '没入型環幕映像『千年の一瞬』',
        body:
          '現在、270度の環幕シアターにいます。映像『千年の一瞬』は上映時間6分30秒。四季の移ろいを手がかりに、この都市の千年にわたる城址の変遷と日常の営みを描きます。\n映像は8K投影と立体音響を採用しています。各回の開始前には、手すりにつかまり、ご高齢の方やお子様に気を配るようお伝えください。登場する古城壁、埠頭、灯籠祭りの場面は、考古資料と古写真に基づいて復元されています。\n解説ヒント：終了後に照明が明るくなったら、「歴史は遠くの標本ではなく、私たちの足元の道です」と一言で締め、古代文明ホールへ誘導しましょう。',
      },
    },
  },
  {
    code: 'P-201',
    hallCode: 'H02',
    contents: {
      zh: {
        title: '青铜重器·后母戊鼎（1:1 仿制件）',
        body:
          '这件展品是商代晚期青铜重器后母戊鼎的 1:1 仿制件。原器高 133 厘米、重 832.84 公斤，是目前已知最重的中国古代青铜器。\n鼎腹呈长方形，双耳直立，四足中空；纹饰以饕餮纹为主体，四周衬以云雷纹。鼎腹内壁铸有“后母戊”三字铭文，一般认为是商王为祭祀母亲戊而铸造。\n讲解提示：请观众观察鼎耳侧面的双虎食人纹，并说明真品收藏于中国国家博物馆；本馆为高精度仿制件，表面做旧严格遵循文物修复规范。',
      },
      en: {
        title: 'Bronze Giant: Houmuwu Ding (1:1 Replica)',
        body:
          'This exhibit is a full-size replica of the Houmuwu Ding, the great bronze cauldron of the late Shang dynasty. The original stands 133 cm tall and weighs 832.84 kg — the heaviest ancient Chinese bronze vessel known.\nThe rectangular body rises on four hollow legs with two upright handles. The main decoration is the taotie mask, set against a cloud-and-thunder pattern. Inside the belly are three inscribed characters, Hou Mu Wu, generally read as a vessel cast by a Shang king in memory of his mother Wu.\nGuide tip: point out the two-tigers-devouring-a-man motif on the handles. The authentic ding is held by the National Museum of China; this high-precision replica was patinated following conservation standards.',
      },
      ja: {
        title: '青銅の重器・後母戊鼎（1:1復元品）',
        body:
          'この展示は、殷代後期の青銅重器「後母戊鼎」の1対1復元品です。原器は高さ133センチ、重さ832.84キロで、現在知られる最も重い中国古代青銅器です。\n鼎の腹は長方形で、直立した双耳と中空の四足を持ちます。文様は饕餮（とうてつ）紋を主体とし、周囲に雲雷紋が配されています。腹の内側には「後母戊」の三字銘が鋳出され、殷の王が母・戊を祭るために鋳造したと考えられています。\n解説ヒント：耳の側面にある二虎が人を食らう文様を観察させ、真品は中国国家博物館所蔵であること、本館の復元品は文物修復基準に従って古色仕上げされていることを説明しましょう。',
      },
    },
  },
  {
    code: 'P-202',
    hallCode: 'H02',
    contents: {
      zh: {
        title: '敦煌莫高窟第 220 窟数字展墙',
        body:
          '这面宽 12 米的数字展墙，以高精度扫描还原了敦煌莫高窟第 220 窟的壁画细节，观众可以触控放大，看清颜料颗粒与历代修补留下的痕迹。\n展墙呈现的《维摩诘经变》绘制于初唐，线条流畅，色彩历经千年依然鲜明；所用青金石蓝、朱砂红等矿物颜料，多经由丝绸之路远道而来。\n讲解提示：可鼓励观众用触控条对比“初唐原作层”与“后世补绘层”；并提醒大家不要对旁边的纸质复制品使用闪光灯。',
      },
      en: {
        title: 'Dunhuang Cave 220 Digital Mural Wall',
        body:
          'This 12-metre digital wall reproduces the murals of Mogao Cave 220 at Dunhuang through high-resolution scanning. Visitors can pinch and zoom to inspect pigment grains and the traces of repairs made across centuries.\nThe featured Vimalakirti Sutra illustration was painted in the early Tang dynasty. Its fluid lines and vivid colours survive after more than a thousand years; mineral pigments such as lapis lazuli blue and cinnabar red travelled largely along the Silk Road.\nGuide tip: invite visitors to compare the “early Tang original layer” with the “later repainted layer” on the touch bar, and remind them not to use flash photography on the paper reproductions nearby.',
      },
      ja: {
        title: '敦煌・莫高窟第220窟デジタル壁画ウォール',
        body:
          '幅12メートルのこのデジタルウォールは、敦煌莫高窟第220窟の壁画を高精細スキャンで再現しています。タッチで拡大し、顔料の粒子や歴代の補修の跡まで観察できます。\n展示されている『維摩詰経変』は初唐の制作で、流れるような線と千年を経てなお鮮やかな色彩が特徴です。ラピスラズリの青や朱砂の赤などの鉱物顔料の多くは、シルクロードを経て運ばれました。\n解説ヒント：タッチ操作で「初唐の原作層」と「後世の補绘層」を比較させ、隣の紙本複製品にはフラッシュ撮影をしないよう促しましょう。',
      },
    },
  },
  {
    code: 'P-301',
    hallCode: 'H03',
    contents: {
      zh: {
        title: '虎门销烟池场景复原',
        body:
          '1839 年 6 月，林则徐在广东虎门主持销烟，历时 23 天，销毁鸦片 1188 吨。眼前的场景复原了销烟池的结构：池底铺石、四周钉板，先引入盐卤，再投入鸦片，最后撒入生石灰；池水沸腾，烟土化作渣沫，随退潮汇入大海。\n虎门销烟是中国人民反抗外来毒品侵略的重要标志，也成为第一次鸦片战争的直接导火索。\n讲解提示：可结合展柜中的结构模型，讲解“盐卤浸泡—石灰销化—潮水冲刷”三步工艺，并引导观众思考禁毒的当代意义。',
      },
      en: {
        title: 'Humen Opium-Destruction Pools: Scene Reconstruction',
        body:
          'In June 1839, Lin Zexu oversaw the destruction of opium at Humen, Guangdong. Over 23 days, 1,188 tonnes of opium were destroyed. This scene reconstructs the pools: stone-paved bottoms and timber-lined walls, filled first with brine, then with opium, and finally with quicklime. The water boiled; the drug broke into foam and residue that flowed out with the retreating tide.\nThe destruction became a defining symbol of Chinese resistance to foreign drug trafficking and the immediate trigger of the First Opium War.\nGuide tip: use the structural model in the case to explain the three steps — brine soaking, lime decomposition, tidal flushing — and connect the story to today’s anti-drug efforts.',
      },
      ja: {
        title: '虎門のアヘン廃棄池・場面復元',
        body:
          '1839年6月、林則徐は広東・虎門でアヘン廃棄を指揮し、23日間で1188トンを処分しました。目の前の場面は廃棄池の構造を復元しています。底に石を敷き、四周に板を打ち、まず塩水を入れ、次にアヘンを投入し、最後に生石灰を撒きます。池水は沸騰し、阿片は泡と残渣となって引き潮とともに海へ流れました。\n虎門での廃棄は、外国からの麻薬侵略に抗する中国人民の重要な象徴であり、第一次アヘン戦争の直接の引き金となりました。\n解説ヒント：展示ケースの構造模型を使い、「塩水に浸す—石灰で分解する—潮で流す」の三段階を説明し、現代の薬物防止へと話をつなげましょう。',
      },
    },
  },
  {
    code: 'P-302',
    hallCode: 'H03',
    contents: {
      zh: {
        title: '开国大典天安门城楼微缩模型',
        body:
          '这是按 1:20 比例制作的天安门城楼微缩模型，还原了 1949 年 10 月 1 日开国大典当天的布置：红灯笼、标语、主席台话筒与旗杆位置均依据历史照片与档案考证。\n模型旗杆高约 3.5 米，对应真实旗杆 22 米；电动装置可演示五星红旗沿旗杆缓缓升起的全过程。\n讲解提示：可邀请观众寻找城楼上的八盏大红宫灯，并讲述开国大典上国旗由电动升降装置配合人工按钮升起的历史细节。',
      },
      en: {
        title: 'Tiananmen Rostrum Model from the Founding Ceremony',
        body:
          'This 1:20 scale model recreates the Tiananmen rostrum as it appeared on 1 October 1949, at the founding ceremony of the People’s Republic of China. The red lanterns, slogans, podium microphones and flagpole position are all verified against historical photographs and archives.\nThe model flagpole is about 3.5 metres tall, representing the real 22-metre pole; an electric mechanism demonstrates the Five-star Red Flag rising slowly to the top.\nGuide tip: ask visitors to find the eight large red palace lanterns on the rostrum, and tell the story of how the flag was raised by an electric hoist controlled with a manual button.',
      },
      ja: {
        title: '开国大典・天安門城楼の縮尺模型',
        body:
          'これは1949年10月1日の中華人民共和国开国大典当日の天安門城楼を再現した1/20模型です。赤い提灯、スローガン、演壇のマイク、旗竿の位置は、歴史写真と公文書に基づいて考証されています。\n模型の旗竿は高さ約3.5メートルで、実物の22メートルに対応します。電動装置により五星紅旗がゆっくりと掲揚される様子を再現できます。\n解説ヒント：城楼上の八つの大きな赤い宮灯を探させ、开国大典で国旗が電動昇降装置と手動ボタンで掲げられた歴史的な细节を紹介しましょう。',
      },
    },
  },
  {
    code: 'P-401',
    hallCode: 'H04',
    contents: {
      zh: {
        title: '神舟载人飞船返回舱（实物备份舱）',
        body:
          '您面前的是神舟载人飞船返回舱的实物备份舱，外形像一口巨大的钟，高约 2.5 米，底部直径 2.5 米。返回舱是航天员往返太空的唯一座舱；再入大气层时舱外温度可达上千摄氏度，依靠烧蚀防热层保护舱内。\n舱体表面的焦黑痕迹，是真实再入烧蚀留下的印记；舱内可以看到航天员座椅、仪表板与伞舱结构。\n讲解提示：请观众留意舱壁的烧蚀层与圆形舷窗。返回舱在距地面约 10 公里时依次打开减速伞和主伞，最终以约每秒 2 米的速度着陆。',
      },
      en: {
        title: 'Shenzhou Crewed Spacecraft Return Capsule (Backup Article)',
        body:
          'Before you is the physical backup capsule of the Shenzhou crewed spacecraft, shaped like a giant bell — about 2.5 metres tall and 2.5 metres across at its base. The return capsule is the only cabin that carries astronauts back from space. During atmospheric re-entry the outside can reach over a thousand degrees Celsius; an ablative heat shield protects the interior.\nThe scorched marks on the hull are genuine traces of re-entry ablation. Inside, visitors can see the crew seats, instrument panel and parachute bay.\nGuide tip: draw attention to the ablative layer and the round window. At about 10 km above the ground the drogue parachute and then the main parachute deploy, and the capsule lands at roughly 2 metres per second.',
      },
      ja: {
        title: '神舟有人宇宙船・帰還カプセル（実物予備機）',
        body:
          '目の前にあるのは、神舟有人宇宙船の帰還カプセルの実物予備機です。巨大な鐘のような形で、高さ約2.5メートル、底部の直径も2.5メートル。帰還カプセルは宇宙飛行士が宇宙と地上を往復する唯一の居室です。大気圏再突入時には機外温度が摂氏千度を超え、焼蚀式熱防護層が機内を守ります。\n機体表面の焦げた痕跡は、実際の再突入で残ったものです。内部には飛行士用シート、計器盤、パラシュート格納部が見えます。\n解説ヒント：機壁の焼蚀層と丸い舷窓に注目させましょう。高度約10キロで減速傘、主傘の順に開き、毎秒約2メートルで着陸します。',
      },
    },
  },
  {
    code: 'P-402',
    hallCode: 'H04',
    contents: {
      zh: {
        title: 'AI 互动展项《与古人对话》',
        body:
          '本展项基于本馆文物知识图谱训练。观众可选择一位历史人物形象，用文字或语音提问；系统会依据经过审核的史料生成回答，并标注引用的展品与文献。\n为保证内容准确，AI 的回答范围限定在本馆知识库内；遇到无法确认的问题，它会明确说明，并建议观众前往咨询台。\n讲解提示：建议讲解员先示范一个问题，例如“后母戊鼎是怎样铸造的？”，再请观众体验。若发现回答有误，可通过展项右下角的“内容纠错”按钮反馈，审核员会在审核台处理。',
      },
      en: {
        title: 'AI Interactive Exhibit: Conversations with the Past',
        body:
          'This exhibit is built on the museum’s artefact knowledge graph. Visitors choose a historical figure and ask questions by text or voice; the system answers only from reviewed historical sources and cites the exhibits and documents it uses.\nTo stay accurate, the AI is confined to the museum’s knowledge base. When a question cannot be verified, it says so plainly and directs visitors to the information desk.\nGuide tip: demonstrate first with a question such as “How was the Houmuwu Ding cast?”, then let visitors try. If an answer looks wrong, use the “Report an error” button at the bottom-right; reviewers handle the feedback in the review console.',
      },
      ja: {
        title: 'AIインタラクティブ展示『古人との対話』',
        body:
          'この展示は、当館の文物ナレッジグラフに基づいています。来場者は歴史上の人物を選び、文字または音声で質問できます。システムは審査済みの史料に基づいて回答し、引用した展示品や文献を表示します。\n正確性を保つため、AIの回答範囲は当館の知識ベース内に限定されています。確認できない質問には、その旨を明示し、インフォメーションカウンターへ案内します。\n解説ヒント：まず「後母戊鼎はどのように鋳造されたのですか？」といった質問を讲解员が示范し、その後に来場者へ体験させましょう。回答の誤りは右下の「内容纠错」ボタンから報告でき、審査員が審査台で対応します。',
      },
    },
  },
];
