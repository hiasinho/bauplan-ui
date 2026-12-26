# The floor plan, its walkthrough ruler and the invite form need new HTML. Everything else is composed.
module BauplanUI
  ROOM = {record: {name: :text, x: :number, y: :number, w: :number, d: :number}}
  PROJECT = {record: {title: :text, detail: :text, cover: :src, stage: :text, area: :text, review: :text, rooms: {list: ROOM}}}

  register :plan_view, kind: :media, required: {title: :text, src: :src, rooms: {list: ROOM}} do |n|
    rooms = n[:rooms]
    width = rooms.map { |r| r[:x] + r[:w] }.max
    depth = rooms.map { |r| r[:y] + r[:d] }.max
    div(class: 'bpu-art bpu-plan', data_ratio: 'wide', data_view: 'render') do
      img(src: n[:src], alt: "#{n[:title]}, exterior view")
      svg(viewBox: "-1 -1 #{width + 2} #{depth + 2}", role: 'img',
          aria_label: "Floor plan of #{n[:title]}: #{rooms.map { |r| r[:name] }.join(', ')}") do |s|
        rooms.each_with_index do |r, i|
          s.g(class: 'bpu-room', data_current: i.zero?) do
            s.rect(x: r[:x], y: r[:y], width: r[:w], height: r[:d])
            s.text(x: r[:x] + r[:w] / 2.0, y: r[:y] + r[:d] / 2.0) { (i + 1).to_s }
          end
        end
      end
    end
  end

  register :walk_ruler, kind: :control, required: {rooms: {list: ROOM}} do |n|
    first = n[:rooms].first
    label = "#{first[:name]} · #{(first[:w] * first[:d]).round} m²"
    div(class: 'bpu-walk') do
      input(type: 'range', min: 0, max: n[:rooms].size - 1, step: 1, value: 0, aria_label: 'Room walkthrough',
            aria_valuetext: "Room 1 of #{n[:rooms].size}: #{label}")
      div { span { plain label }; span { plain "1 / #{n[:rooms].size}" } }
    end
  end

  compose :project_viewer, kind: :group, required: {project: PROJECT} do |n|
    p = n[:project]
    controls = %w[shuffle skip-back play skip-forward repeat-2].zip(['Random project order', 'Previous project', 'Play walkthrough', 'Next project', 'Repeat project']).map do |icon, label|
      action = {ui: 'button', icon: icon, icon_only: true, label: label,
        variant: icon == 'play' ? 'solid' : 'ghost', data: {cmd: icon}}
      action[:pressed] = false if %w[shuffle repeat-2].include?(icon)
      action
    end
    {ui: 'card', data: {example: 'viewer'},
     media: {ui: 'plan_view', title: p[:title], src: p[:cover], rooms: p[:rooms]},
     children: [
       {ui: 'split', data: {example: 'now'}, children: [
         {ui: 'stack', gap: 'xs', children: [{ui: 'text', role: 'title', text: p[:title]}, {ui: 'text', role: 'muted', text: p[:detail]}]},
         {ui: 'cluster', gap: 'xs', children: [
           {ui: 'button', icon: 'layout-grid', icon_only: true, label: 'Floor plan', variant: 'ghost', pressed: false, data: {cmd: 'plan'}},
           {ui: 'button', icon: 'bookmark', icon_only: true, label: 'Bookmark project', variant: 'ghost', pressed: false, data: {cmd: 'bookmark'}}]}]},
       {ui: 'walk_ruler', rooms: p[:rooms]},
       {ui: 'cluster', justify: 'between', gap: 'xs', data: {example: 'transport'}, children: controls}
     ]}
  end

  compose :review_queue, kind: :group, required: {projects: {list: PROJECT}} do |n|
    {ui: 'card', data: {example: 'projects'}, title: 'Next reviews', actions: [
      {ui: 'button', label: 'View all projects', icon: 'layers', icon_only: true, variant: 'ghost', size: 'sm', data: {cmd: 'projects'}}],
      children: n[:projects].each_with_index.map { |p, i|
        {ui: 'media_row', src: p[:cover], label: p[:title], detail: "#{p[:review]} · #{p[:stage]}", meta: p[:area], data: {project: (i + 1).to_s}}
      }}
  end

  compose :export_panel, kind: :group, required: {title: :text}, optional: {summary: :text},
    required_slots: {fields: [:control], actions: [:action]} do |props|
    summary = props[:summary] ? [{ui: 'text', role: 'muted', text: props[:summary], data: {example: 'summary'}}] : []
    {ui: 'card', title: props[:title], data: {example: 'export'},
      children: [*summary, *props[:fields], *props[:actions]]}
  end

  register :inline_form, kind: :layout, required: {fields: ACTIONS} do |n|
    form { nodes(n[:fields]) }
  end

  compose :share, kind: :group, slots: {people: [:content]} do |n|
    {ui: 'card', title: 'Share project', data: {example: 'share'}, children: [
      {ui: 'inline_form', fields: [
        {ui: 'field', label: 'Email address', required: true, hidden_label: true, placeholder: 'Email address', type: 'email', name: 'invite', icon: 'mail'},
        {ui: 'button', label: 'Invite', type: 'submit', variant: 'primary'}]},
      {ui: 'stack', gap: 'lg', children: n.fetch(:people, [])}],
      footer_align: 'between', footer: [
        {ui: 'button', label: 'Copy link', icon: 'link', size: 'sm', variant: 'ghost', data: {cmd: 'copy-link'}},
        {ui: 'select', label: 'Link access', hidden_label: true, options: {'restricted' => 'Only invited', 'public' => 'Anyone with link'}, data: {cmd: 'access'}}]}
  end
end

module Studio
  extend self
  # Fictional demo projects. Rooms are x/y/width/depth in metres, so plans and schedules are computed from them.
  def self.project(title, detail, cover, stage, review, rooms)
    rooms = rooms.map { |name, x, y, w, d| {name: name, x: x, y: y, w: w, d: d} }
    {title: title, detail: detail, cover: cover, stage: stage, area: "#{rooms.sum { |r| r[:w] * r[:d] }} m²", review: review, rooms: rooms}
  end
  PROJECTS = [
    project('West studio', 'Timber studio extension', '/art/studio.webp', 'Developed design', 'Tue 12 Jan', [
      ['Drawing room', 0, 0, 8, 6], ['Model workshop', 8, 0, 5, 6], ['Meeting room', 0, 6, 4, 4],
      ['Entry and stair', 4, 6, 3, 4], ['Materials library', 7, 6, 6, 4]]),
    project('Garden court', 'Courtyard house', '/art/court.webp', 'Concept', 'Thu 21 Jan', [
      ['Living room', 0, 0, 7, 5], ['Kitchen', 7, 0, 5, 5], ['Courtyard', 0, 5, 7, 7],
      ['Bedroom', 7, 5, 5, 4], ['Study', 7, 9, 5, 3]]),
    project('Glass pavilion', 'Park visitor pavilion', '/art/pavilion.webp', 'Technical design', 'Mon 8 Feb', [
      ['Exhibition hall', 0, 0, 12, 7], ['Café', 12, 0, 5, 7], ['Terrace', 0, 7, 9, 3],
      ['Store and WC', 9, 7, 4, 3], ['Office', 13, 7, 4, 3]])
  ]
  def btn(label, cmd, icon = nil, **props)
    {ui:'button',label:label,data:{cmd:cmd},**(icon ? {icon:icon} : {}),**props}
  end
  def txt(text, role='body') = {ui:'text',text:text,role:role}
  def person(who, label, role)
    {ui:'person',label:label,src:"/people/#{who}.jpg",detail:"#{who}@example.com", actions:[
      {ui:'select',label:"Role for #{label}",hidden_label:true, options:{edit:'Can edit',view:'Can view',remove:'Remove'}, value:role, data:{cmd:'role'}}]}
  end
  def metric(period='week')
    value,delta,labels,points = {
      'week'=>['48','18.6%',%w[Mon Tue Wed Thu Fri Sat Sun],[4,6,5,8,7,11,10,9,12,8,9,7,11,13,12,10,14,13,12,9,10,11,12,15,14,17]],
      'month'=>['212','12.4%', ['Dec 1','Dec 7','Dec 14','Dec 21','Dec 28'], [15,28,30,18,26,19,33,27,42,54,49,64,52,48,43,33,44,55,67,71,79,70,74,89,85,91]],
      'year'=>['2,406','23.1%',%w[Jan Mar May Jul Sep Nov Dec],[22,30,28,46,54,39,60,78,72,97,81,110]]
    }.fetch(period)
    {ui:'metric',title:'Drawings issued',value:value,delta:delta,points:points,labels:labels,
      actions:[{ui:'select',label:'Reporting period',hidden_label:true,options:{week:'Last 7 days',month:'Last 30 days',year:'Last year'},value:period,data:{cmd:'period'}}]}
  end
  def share
    {ui:'share',people:[person('maya','Maya Chen','edit'),person('felix','Felix Hart','edit'),person('june','June Park','view')]}
  end
  def export
    first = PROJECTS.first
    {ui:'export_panel',title:'Export project',summary:"#{first[:title]} · #{first[:rooms].size} rooms · #{first[:area]}",fields:[
      {ui:'segments',label:'File type',name:'format',options:{svg:'SVG plan',csv:'CSV rooms',json:'JSON'},value:'svg'},
      {ui:'select',label:'Drawing scale',options:{'50'=>'1:50','100'=>'1:100','200'=>'1:200'},value:'100'},
      {ui:'switch',label:'Include room areas', checked:true}],
      actions:[btn('Export project','export','download',variant:'solid',full:true)
    ]}
  end
  def preferences
    {ui:'card',title:'Walkthrough',data:{example:'walkthrough'},children:[
      {ui:'switch',label:'Continue',hint:'Open the next project when a tour ends',checked:true,data:{cmd:'autoplay'}},
      {ui:'switch',label:'Repeat project',hint:'Tour the current project again',data:{cmd:'repeat'}},
      {ui:'switch',label:'Random order',hint:'Pick the next project at random',checked:false,data:{cmd:'shuffle-setting'}}]}
  end
  def gallery
    {ui:'grid',columns:3, gap:'lg',data:{example:'gallery'}, children:[
      [{ui:'project_viewer',project:PROJECTS.first},{ui:'review_queue',projects:PROJECTS.drop(1)}],
      [metric,export],[share,preferences]
    ].map { |nodes| {ui:'stack',gap:'lg',children:nodes} }}
  end
  def catalog
    {ui:'index',title:'Project register',description:'Design stage and upcoming reviews',headers:['Project','Status','Area','Next review','Action'],
      actions:[{ui:'field',label:'Filter projects',type:'search',hidden_label:true,placeholder:'Find a project',icon:'search',data:{cmd:'filter'}}],
      rows: PROJECTS.each_with_index.map { |p,i| [{ui:'person',label:p[:title],detail:p[:detail],src:p[:cover]},
        {ui:'badge',label:['In review','Draft','Approved'][i],tone:%w[warning neutral positive][i],dot:true},
        txt(p[:area]),txt(p[:review]),btn('Open',"open-#{i}",'arrow-up-right',size:'sm')] }}
  end
  def settings
    {ui:'settings',title:'Workspace settings',description:'Changes stay in this demo.', groups:[
      {ui:'card',title:'Profile',children:[{ui:'field',label:'Display name',value:'Maya Chen',name:'display_name',required:true},
        {ui:'field',type:'email',label:'Email',value:'maya@example.com',name:'email',required:true}],footer:[btn('Reset','reset-profile',nil,type:'reset',variant:'ghost'),btn('Save changes','save-profile',nil,type:'submit',variant:'primary')]},
      {ui:'card',title:'Notifications',children:[{ui:'switch',label:'New comments',hint:'When someone comments on your drawings',checked:true},
        {ui:'switch',label:'Weekly review summary',hint:'Every Monday morning'}]},
      {ui:'card',title:'Project defaults',children:[{ui:'select',label:'Visibility', options:{private:'Only invited people',anyone:'Anyone with link'}},
        {ui:'select',label:'Default drawing scale',name:'scale',options:{'50'=>'1:50','100'=>'1:100','200'=>'1:200'},value:'100'},
        {ui:'checkbox',label:'Allow drawing downloads',checked:true}]}]}
  end
end
