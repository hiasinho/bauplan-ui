# frozen_string_literal: true

module BauplanUI
  # Check the browser's parsed tree, not a second approximation of component rules.
  # A fragment can legitimately reference controls in its enclosing document.
  def self.lint(node = nil, document: false, **props)
    node = props if node.nil? && !props.empty?
    issues = diagnose(node)
    return issues unless issues.empty?
    begin
      require 'nokogiri'
    rescue LoadError
      fail_at('$', 'HTML lint requires the optional nokogiri gem. Add it to the development bundle.')
    end
    tree = normalize(node)
    Semantics.new(tree, document).issues
  end

  class Semantics
    REFERENCES = %w[for list popovertarget commandfor aria-controls aria-labelledby aria-describedby
      aria-errormessage aria-activedescendant aria-details aria-owns headers form data-bpu-dialog].freeze
    LABELABLE = %w[button input meter output progress select textarea].freeze
    attr_reader :issues

    def initialize(tree, document)
      @issues, @document, @paths = [], document, Hash.new { |hash, key| hash[key] = [] }
      index_sources(tree)
      fragment = Nokogiri::HTML5.fragment(View.new(tree).call, max_tree_depth: -1, max_errors: 100)
      # HTML5 repairs nested anchors/buttons into siblings before CSS can see them.
      fragment.errors.each do |error|
        next unless error.message.match?(/Start tag '(button|a)' isn't allowed here/)
        issue('nested_control', nil, nil, error.message.lines.first.strip,
          'Move the inner control outside its interactive wrapper.')
      end
      @targets = fragment.css('[id]').group_by { |el| el['id'] }
      @targets.each do |id, nodes|
        paths = @paths[['id', id]]
        nodes.drop(1).each_with_index do |_, i|
          issue('duplicate_id', paths[i + 1], id, "Multiple elements use id #{id.inspect}.",
            'Assign a unique id and update the references to it.', related_path: paths.first || '$')
        end
      end
      fragment.css(REFERENCES.map { |attr| "[#{attr}]" }.join(',')).each do |el|
        (el.keys & REFERENCES).each do |attr|
          el[attr].split.each { |id| check(el, attr, id) }
        end
      end
      # Ordinary fragment links may refer to another route's state. Error links
      # specifically promise to move focus to a field on this page.
      fragment.css('.bpu-error-summary a[href^="#"]').each { |el| check(el, 'field', el['href'][1..]) }
      fragment.css('button, a[href]').each do |el|
        next unless el.at_css('a[href], button, select, textarea, input:not([type=hidden])')
        issue('nested_control', @paths[['id', el['id']]].first, el['id'], 'An interactive wrapper contains a control.',
          'Use sibling controls or a separate primary action.')
      end
    end

    private

    def index_sources(value)
      case value
      when Array then value.each { |item| index_sources(item) }
      when Hash
        if (path = value.instance_variable_get(:@bauplan_ui_path))
          %i[id for form].each { |key| @paths[[key.to_s, value[key]]] << "#{path}.#{key}" if value[key] }
          value[:aria]&.each do |key, refs|
            refs.to_s.split.each { |id| @paths[["aria-#{key}", id]] << "#{path}.aria.#{key}" }
          end
          if value[:ui] == 'error_summary'
            value[:errors].each_with_index { |e, i| @paths[['field', e[:field]]] << "#{path}.errors[#{i}].field" }
          end
          index_dialog_items(value, path)
        end
        value.each_value { |item| index_sources(item) }
      end
    end

    # Menu items are records without a path of their own. Disabled ones render no reference.
    def index_dialog_items(node, path)
      groups = case node[:ui]
               when 'dropdown_menu', 'context_menu' then [[path, node[:items]]]
               when 'menubar' then node[:menus].each_with_index.map { |menu, i| ["#{path}.menus[#{i}]", menu[:items]] }
               else []
               end
      groups.each do |prefix, items|
        items.each_with_index do |item, i|
          @paths[['data-bpu-dialog', item[:dialog]]] << "#{prefix}.items[#{i}].dialog" if item[:dialog] && !item[:disabled]
        end
      end
    end

    def check(el, attr, id)
      path = @paths[[attr, id]].shift
      target = @targets[id]&.first
      unless target
        return issue('missing_reference', path, id, "#{attr} points to missing id #{id.inspect}.",
          'Render the target or correct its id. For a fragment, check the enclosing document.',
          severity: @document ? 'error' : 'warning')
      end
      valid = case attr
              when 'for' then el.name != 'label' || (LABELABLE.include?(target.name) && target['type'] != 'hidden')
              when 'list' then target.name == 'datalist'
              when 'form' then target.name == 'form'
              when 'popovertarget' then target.key?('popover')
              # The overlays script opens the dialog inside a :dialog wrapper, not any element with the id.
              when 'data-bpu-dialog'
                target.classes.include?('bpu-dialog') && target.element_children.any? { |child| child.name == 'dialog' }
              else true
              end
      return if valid
      issue('invalid_target', path, id, "#{el.name}[#{attr}] cannot target this #{target.name}.",
        attr == 'data-bpu-dialog' ? 'Use the authored id of a :dialog node.' : 'Reference a compatible element.',
        related_path: @paths[['id', id]].first || '$')
    end

    def issue(code, path, id, message, suggestion, severity: 'error', related_path: nil)
      @issues << {code: code, severity: severity, path: path || '$', id: id, message: message,
                  suggestion: suggestion, related_path: related_path}.compact
    end
  end
end
