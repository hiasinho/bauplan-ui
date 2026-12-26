# frozen_string_literal: true
require 'minitest/autorun'
require 'nokogiri'
require_relative '../../lib/bauplan_ui'

class ActionsTest < Minitest::Test
  def fragment(node)
    Nokogiri::HTML5.fragment(BauplanUI.render(JSON.parse(node.to_json)))
  end

  def test_contract_exposes_all_binding_paths
    specs = BauplanUI.contract[:components]
    assert_includes specs.fetch("data_table")[:interactions].fetch("$.rows[]"), :confirm
    assert_includes specs.fetch("sidebar")[:interactions].fetch("$.groups[].links[].links[]"), :method
    assert_equal %i[action disabled], specs.fetch("tabs")[:interactions].fetch("$.items[]")
    assert_empty specs.fetch("accordion")[:interactions]
    assert_includes specs.fetch("alert_dialog")[:interactions].fetch("$.accept"), :action
  end

  def test_click_targets_share_the_same_contract
    btn = {ui: :button, label: 'Open'}
    controls = [btn, {ui: :link, label: 'Open'}, {ui: :media_row, label: 'Open', src: '/cover.jpg'},
      {ui: :card, title: 'Open', children: [btn]}, {ui: :person, label: 'Open', actions: [btn]}]
    controls.each do |node|
      web = fragment(node.merge(href: '/next', frame: 'results', target: '_blank', rel: 'external'))
      assert web.at_css('a[href="/next"][data-turbo-frame=results][rel="external noopener"]'), node.to_s
      assert_empty web.css('a button,button a,button button,a a')
      client = fragment(node.merge(action: 'player#play', params: {'track-id'=>'42'}))
      assert client.at_css('button[data-action="click->player#play"][data-player-track-id-param="42"]')
      inactive = fragment(node.merge(action: 'player#play', disabled: true))
      assert_empty inactive.css('[data-action],a[href]')
      assert inactive.at_css('button[disabled]')
      mutation = fragment(node.merge(href: '/tracks/42', method: :patch, confirm: 'Archive?'))
      assert mutation.at_css('button[type=button][data-bpu-method=patch][data-bpu-question="Archive?"]')
      assert_empty mutation.css('form,a')
    end
    assert_empty fragment(btn.merge(loading: true, href: '/tracks')).css('a')
  end

  def test_nested_actions_in_menus_and_toasts
    trigger = {ui: :button, label: 'More'}
    items = [{label:'Preview', action:'player#play'}, {label:'Learn more', href:'?more=1'},
      {label:'Remove', href:'/tracks/4', method:'delete', confirm:'Remove?'}, {label:'Locked', action:'player#play', disabled:true}]
    menus = %w[dropdown_menu context_menu].map { |ui| {ui:ui, trigger:trigger, items:items} }
    menus << {ui:'menubar',label:'Browse',menus:[{label:'More', items:items}]}
    menus << {ui:'command', label:'Search',trigger:trigger,items:items}
    menus.each do |menu|
      nodes = fragment(menu).css('.bpu-menu-item')
      assert_equal 'click->player#play', nodes[0]['data-action']
      assert_equal '?more=1', nodes[1]['href']
      assert_equal 'delete', nodes[2]['data-bpu-method']
      assert_nil nodes[3]['data-action']
      assert_equal 'true', nodes[3]['aria-disabled']
    end
    dialog = fragment(ui: :alert_dialog, title: 'Remove?', description:'This will remove a track.',
      confirm:'Remove', trigger:trigger, accept:{href:'/tracks/4', method:'delete'})
    assert dialog.at_css('button[data-bpu-confirm][data-bpu-method=delete]')
    assert fragment(ui: :toast, title: 'Added', link: items[0]).at_css('button.bpu-toast-link[data-action]')
  end

  def test_bad_combinations_have_precise_paths
    btn = {ui: :button, label: 'Open'}
    [{href:'/x',action:'a#b'}, {href:'/x',type: :submit}, {method:'post'}, {confirm:'Sure?'},
     {action:'go()'}, {action:'a#b', data:{action:'c#d'}}, {href:'/x', data:{'turbo-method'=>'delete'}},
     {href:'//host',method:'post'}, {href:'https://example.org',method:'delete'}, {href:'#preview',method:'delete'},
     {href:'?q=1',method:'patch'}, {href:'/x',method:'delete',target:'_blank'}, {href:'/x',method:'get',confirm:'Really?'},
     {href:'/x',method:'trace'}, {action:'a#b',close:true}, {params:{id:'17'}}, {action:'a#b',type: :reset}].each do |bad|
      assert_raises(BauplanUI::Invalid, bad.inspect) { BauplanUI.validate(btn.merge(bad)) }
    end
    e = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :breadcrumb,items:[{label:'Home',href:'/'},{label:'Oops',method:'post'}]) }
    assert_equal '$.items[1].method', e.path
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :dialog,title:'Edit',trigger:btn.merge(action:'a#b'),children:[]) }
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :card,children:[],href:'/x') }
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :link,label:'Open') }
  end

  def test_formaction_submits_the_surrounding_form_elsewhere
    btn = {ui: :button, label: 'Save copy', type: :submit}
    html = fragment(btn.merge(formaction: '/tracks/42/copies?draft=1', name: 'commit', value: 'copy', form: 'editor',
      data: {'turbo-confirm'=>'Copy it?'}))
    assert html.at_css('button[type=submit][formaction="/tracks/42/copies?draft=1"][form=editor][name=commit]')
    assert_empty html.css('a,[data-bpu-method],[data-action]')
    assert_nil fragment(btn).at_css('button')['formaction']
    ['https://example.org/x', '//example.org', '/\\example.org', '?copy=1', '#copy', 'mailto:a@b.c', 'javascript:x', ''].each do |url|
      error = assert_raises(BauplanUI::Invalid, url) { BauplanUI.validate(btn.merge(formaction: url)) }
      assert_equal '$.formaction', error.path
    end
    [{type: :button}, {type: :reset}, {type: nil}, {href: '/x'}, {action: 'a#b'}, {type: :button, href: '/x'},
     {type: :button, action: 'a#b'}, {href: '/x', method: :post}, {method: :post}, {confirm: 'Sure?'}, {close: true}].each do |bad|
      node = btn.merge(formaction: '/copies').merge(bad).compact
      assert_raises(BauplanUI::Invalid, bad.inspect) { BauplanUI.validate(node) }
    end
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :link, label: 'Copy', href: '/x', formaction: '/copies') }
  end

  def test_contract_documents_confirmation_and_formaction
    contract = BauplanUI.contract[:interaction]
    assert_match(/BauplanUI\.config\.confirm/, contract[:confirmation])
    assert_match(/type submit/, contract[:formaction])
  end
end
