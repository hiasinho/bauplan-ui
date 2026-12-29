# frozen_string_literal: true
module BauplanUI
  # Reuse this schema on both nodes and embedded records. The :action type
  # opts the entire record into the same cross-field checks during normalization.
  INTERACTION = {
    href: :href, action: :action, params: :attrs, method: %w[get post put patch delete], confirm: :text,
    frame: :id, target: %w[_self _blank _parent _top], rel: :text, disabled: :bool
  }.freeze
  EVENTS = {
    'bauplan-ui:select' => {sources: %w[dropdown_menu context_menu menubar command], detail: %w[value], optional_detail: {checked: 'Proposed boolean for a checkbox menu item'}, cancelable: true},
    'bauplan-ui:confirm' => {sources: %w[alert_dialog], detail: [], cancelable: true},
    'bauplan-ui:change' => {sources: %w[tabs sidebar resizable data_table date_picker calendar], cancelable: false, detail: 'component-specific state'},
    'bauplan-ui:dismiss' => {sources: %w[alert], cancelable: false},
    'bauplan-ui:copy' => {sources: %w[code_block], detail: %w[length], cancelable: false},
    'bauplan-ui:otp-complete' => {sources: %w[input_otp], detail: %w[value], cancelable: false},
    'bpu:otp-complete' => {alias_for: 'bauplan-ui:otp-complete', sources: %w[input_otp], detail: %w[value], cancelable: false}
  }.freeze
  ACTION_CONTRACT = {
    properties: INTERACTION, applies_when: 'schema includes action: action',
    activation: 'href or action, never both. action expands to click->controller#method. Use data.action separately for raw hooks.',
    navigation: 'GET href renders an anchor. target and rel require navigation. frame targets a Turbo Frame.',
    mutation: 'post/put/patch/delete require a root-relative href and bauplan-ui.js. Optional confirm. A temporary POST form carries _method and the Rails CSRF meta token. Use bauplan_ui_form for no-JS.',
    confirmation: 'window.BauplanUI.config.confirm = (message, form, submitter) => boolean or promise. Falls back to Turbo.config.forms.confirm, then window.confirm. A falsy answer, an error or leaving the page sends nothing.',
    formaction: 'Buttons only: with type submit, a root-relative path that receives the surrounding form instead of its own action. The form keeps its method and _method, so route the same verb. Never with href or action. Rails signs form tokens per action: without Turbo pass authenticity_token: form_authenticity_token to bauplan_ui_form.',
    menu: 'Use current for a GET destination, form to submit by ID, checked for a toggle or dialog for a separate dialog ID. Space toggles without closing. Cancel bauplan-ui:select to prevent activation.',
    conflicts: 'Do not combine with submit/reset, close, overlay triggers, or data.action (except on button and link GET anchors). Disabled/loading removes bindings.',
    row: 'Array of cells or {cells: [...], label: accessible name, href or action, ...interaction}.'
  }.freeze

  def self.bound?(node) = !!(node[:href] || node[:action])
  def self.mutation?(node) = node[:method] && node[:method] != 'get'

  # Locate user-facing destinations in a schema, including item records
  # nested under groups and the alternate, labelled form of a table row.
  def self.interaction_paths(spec, prefix = '$')
    props = (spec[:record] || spec[:required] || {}).merge(spec.fetch(:optional, {}))
    paths = {}
    if props[:action] == :action
      paths[prefix] = props.keys & INTERACTION.keys
      paths[prefix] += %i[data checked dialog current form] if spec[:menu_item]
    end
    props.each do |name, type|
      next unless type.is_a?(Hash)
      path = "#{prefix}.#{name}"
      while type.is_a?(Hash) && type.key?(:list)
        path += '[]'
        type = type[:list]
      end
      next unless type.is_a?(Hash)
      paths.merge!(interaction_paths(type, path)) if type[:record]
      paths[path] = INTERACTION.keys if type[:row]
    end
    paths
  end

  def self.validate_interaction(n, path, menu_item: false)
    invalid = ->(key, detail) { fail_at("#{path}.#{key}", detail) }
    if menu_item
      n[:data]&.each_key do |key|
        invalid.call("data.#{key}", 'reserved by BauplanUI') if RESERVED[:data].include?(key) || key.start_with?("bpu-")
      end
      if n[:form]
        if bound?(n) || n.key?(:checked) || n[:dialog] || n[:current] ||
           n[:data]&.keys&.intersect?(%w[action turbo-method turbo-confirm turbo-frame])
          invalid.call(:form, 'use an external form without another menu action')
        end
      end
      if n[:dialog]
        invalid.call(:dialog, 'cannot combine dialog with href, action, checked or data.action') if bound?(n) || n.key?(:checked) || n.dig(:data, 'action')
      end
      invalid.call(:checked, 'cannot combine checked with href') if n[:href] && n.key?(:checked)
    end
    invalid.call(:action, 'choose href or action') if n[:action] && n[:href]
    invalid.call(:params, 'requires action') if n[:params] && !n[:action]
    maps = [:data]
    if n[:ui] == "item" && n[:primary_data]
      invalid.call(:primary_data, "requires href or action") unless bound?(n)
      if n[:data] && item_root_action?(n)
        (n[:data].keys & n[:primary_data].keys).each do |key|
          invalid.call("primary_data.#{key}", "duplicates data.#{key} on the primary action")
        end
      end
      maps << :primary_data
    end
    n[:params]&.each_key do |k|
      key = "#{n[:action].split('#').first.downcase}-#{k}-param"
      maps.each { |map| invalid.call("#{map}.#{key}", 'conflicts with params') if n.dig(map, key) }
    end
    %i[method frame target rel].each do |key|
      next if n[:ui] == 'pagination' && n[:mode] == 'cursor' && %i[frame target].include?(key)
      invalid.call(key, 'requires href') if n[key] && !n[:href]
    end
    if mutation?(n)
      invalid.call(:href, 'mutations require a site-local path starting with /') unless n[:href].start_with?('/')
      %i[target rel].each { |k| invalid.call(k, 'only applies to navigation') if n[k] }
    elsif n[:confirm]
      invalid.call(:confirm, 'requires a non-GET method')
    end
    if n[:formaction]
      invalid.call(:formaction, 'cannot be combined with href or action') if bound?(n)
      invalid.call(:formaction, 'requires type submit') unless n[:type] == 'submit'
      invalid.call(:formaction, 'requires a site-local path starting with /') unless n[:formaction].start_with?('/')
    end
    return unless bound?(n)
    invalid.call(:type, 'submit/reset cannot also have an interaction') if n[:type] && n[:type] != 'button'
    invalid.call(:close, 'cannot close and activate another action') if n[:close]
    invalid.call(:pressed, 'navigation cannot have a pressed state') if n[:href] && n.key?(:pressed)
    %i[form value name].each { |key| invalid.call(key, 'not a form control') if n[:ui] == "button" && n[:href] && n[key] }
    maps.each do |map|
      next unless n[map]
      %w[action turbo-method turbo-confirm turbo-frame].each do |key|
        next if key == 'action' && %w[link button].include?(n[:ui]) && n[:href] && !mutation?(n)
        next if key == 'turbo-frame' && n[:href] && !n[:frame] && !mutation?(n)
        invalid.call("#{map}.#{key}", 'conflicts with the declared interaction') if n[map].key?(key)
      end
    end
  end

  class View
    def action_tag(n, **options)
      disabled = n[:disabled] || n[:loading]
      if disabled
        options[:disabled] = true unless %w[menuitem menuitemcheckbox option].include?(options[:role])
        options.delete_if { |key, _| %w[data-action data-turbo-method data-turbo-confirm data-turbo-frame].include?(key.to_s) }
      elsif BauplanUI.mutation?(n)
        options.merge!(data_bpu_method: n[:method], data_bpu_url: n[:href], data_bpu_question: n[:confirm], data_bpu_frame: n[:frame])
      elsif n[:href]
        rel = n[:rel]
        rel = (rel.to_s.split + %w[noopener]).uniq.join(' ') if n[:target] == '_blank'
        options[:data_turbo_frame] = n[:frame] if n[:frame]
        return a(**options.except(:type, :disabled), href: n[:href], target: n[:target], rel: rel) { yield }
      elsif n[:action]
        options[:data_action] = "click->#{n[:action]}"
        n[:params]&.each { |k, v| options["data-#{n[:action].split('#').first.downcase}-#{k}-param"] = v }
      end
      options[:type] ||= n.fetch(:type, 'button')
      button(**options) { yield }
    end

    # A real, focusable action is a sibling, not a wrapper around other controls.
    def surface_action(n, label)
      return unless BauplanUI.bound?(n)
      action_tag(n, class: 'bpu-sr', data_bpu_primary: true, aria_label: label) {}
    end
  end
end
