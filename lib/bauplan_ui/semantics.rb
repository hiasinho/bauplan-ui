# frozen_string_literal: true

module BauplanUI
  # Check the browser's parsed tree, not a second approximation of component rules.
  # A fragment can legitimately reference controls in its enclosing document.
  def self.lint(node = nil, document: false, **props)
    node = props if node.nil? && !props.empty?
    issues = diagnose(node)
    return issues unless issues.empty?
    tree = normalize(node)
    Semantics.new(View.new(tree).call, document, tree: tree).issues
  end

  # Check the final response across Rails helpers, partials and independent renders.
  # There is no authored tree to evaluate or to supply source paths here.
  def self.lint_html(html, document: true)
    fail_at('$', 'expected a rendered HTML string') unless html.is_a?(String)
    Semantics.new(html, document).issues
  end

  class Semantics
    MAX_PARSE_ERRORS = 1_000
    SINGLE_REFERENCES = %w[list popovertarget commandfor aria-activedescendant form data-bpu-dialog].freeze
    REFERENCES = (SINGLE_REFERENCES + %w[for aria-controls aria-labelledby aria-describedby
      aria-errormessage aria-details aria-owns headers]).freeze
    LABELABLE = %w[button input meter output progress select textarea].freeze
    attr_reader :issues

    def initialize(html, document, tree: nil)
      @issues, @document, @paths = [], document, Hash.new { |hash, key| hash[key] = [] }
      index_sources(tree) if tree
      # A component always renders a fragment, even when checking all its references.
      root = parse(html, full_document: document && !tree)
      check_repairs(root.errors)
      # Nokogiri exposes inert template contents as descendants. The template's
      # own ID is live, but its contents (e.g. a Turbo Stream) aren't in the page.
      root.css('template').each { |template| template.children.remove }
      @targets = root.css('[id]').group_by { |el| el['id'] }
      @targets.each do |id, nodes|
        paths = @paths[['id', id]]
        nodes.drop(1).each_with_index do |_, i|
          issue('duplicate_id', paths[i + 1], id, "Multiple elements use id #{id.inspect}.",
            'Assign a unique id and update the references to it.', related_path: paths.first || '$')
        end
      end
      root.css(REFERENCES.map { |attr| "[#{attr}]" }.join(',')).each do |el|
        (el.keys & REFERENCES).each do |attr|
          reference_ids(attr, el[attr], el.name).each { |id| check(el, attr, id) }
        end
      end
      # Ordinary fragment links may refer to another route's state. Error links
      # specifically promise to move focus to a field on this page.
      root.css('.bpu-error-summary a[href^="#"]').each { |el| check(el, 'field', el['href'][1..]) }
      root.css('fieldset.bpu-conditional[data-bpu-source][data-bpu-equals]').each { |el| check_condition(el) }
      # A fragment can sit inside a Rails form that isn't in this render.
      if @document
        root.css('.bpu-form-steps[data-bpu-steps]').each do |steps|
          next if steps.ancestors('form').any?
          issue('missing_form', @paths[['id', steps['id']]].first, steps['id'], 'Form steps have no enclosing form.',
            'Place form_steps inside form, bauplan_ui_form or form_with so all steps submit together.')
        end
      end
      root.css('button, a[href]').each do |el|
        next if el.css('a[href], button, select, textarea, input').all? { |child| hidden_input?(child) }
        issue('nested_control', @paths[['id', el['id']]].first, el['id'], 'An interactive wrapper contains a control.',
          'Use sibling controls or a separate primary action.')
      end
    end

    private

    def parse(html, full_document:)
      require 'nokogiri'
      # Request one extra diagnostic to distinguish a full budget from overflow.
      options = {max_tree_depth: -1, max_errors: MAX_PARSE_ERRORS + 1}
      full_document ? Nokogiri::HTML5.parse(html, **options) : Nokogiri::HTML5.fragment(html, **options)
    rescue LoadError
      BauplanUI.fail_at('$', 'HTML lint requires the optional nokogiri gem. Add it to the development bundle.')
    end

    # HTML5 drops nested form start tags and splits nested buttons/links into
    # siblings. Match the diagnostic only, never the source excerpt below it.
    def check_repairs(errors)
      table_form = false
      errors.first(MAX_PARSE_ERRORS).each do |error|
        message = error.message.each_line.first.strip
        repair = message.match(/(Start|End) tag '(button|a|form)' isn't allowed here\. Currently open tags: (.+)\.\z/)
        next unless repair
        kind, tag, stack = repair.captures
        open_tags = stack.split(', ')
        next if open_tags.include?('template') || open_tags.include?('select')
        if tag == 'form'
          # In table mode the parser reports a repair, inserts the form and
          # immediately pops it. Its form pointer persists until a repaired end tag.
          if kind == 'End'
            table_form = false
          elsif open_tags.include?('form') || table_form
            issue('nested_form', nil, nil, message, 'Use sibling forms for independent actions.')
          elsif open_tags.include?('table')
            table_form = true
          end
        elsif kind == 'Start' && open_tags.include?(tag)
          issue('nested_control', nil, nil, message, 'Move the inner control outside its interactive wrapper.')
        end
      end
      if errors.size > MAX_PARSE_ERRORS
        issue('parse_error_limit', nil, nil, "HTML repair checks stopped after #{MAX_PARSE_ERRORS} parser errors.",
          'Fix earlier HTML errors and lint the response again.')
      end
    end

    def hidden_input?(element)
      element.name == 'input' && element['type']&.casecmp?('hidden')
    end

    def reference_ids(attr, value, element_name = nil)
      # Empty ARIA values mean unset. An explicit empty form owner is broken.
      return [] if attr.start_with?('aria-') && value.empty?
      # A label targets one exact ID. An output's for attribute is an ID list.
      return [value] if SINGLE_REFERENCES.include?(attr) || (attr == 'for' && element_name == 'label')
      value.split(/[\t\n\f\r ]+/).reject(&:empty?)
    end

    def index_sources(value)
      case value
      when Array then value.each { |item| index_sources(item) }
      when Hash
        if (path = value.instance_variable_get(:@bauplan_ui_path))
          %i[id for form].each { |key| @paths[[key.to_s, value[key]]] << "#{path}.#{key}" if value[key] }
          @paths[['aria-describedby', value[:described_by]]] << "#{path}.described_by" if value[:described_by]
          value[:aria]&.each do |key, refs|
            attr = "aria-#{key}"
            reference_ids(attr, refs.to_s).each { |id| @paths[[attr, id]] << "#{path}.aria.#{key}" }
          end
          if value[:ui] == 'error_summary'
            value[:errors].each_with_index { |e, i| @paths[['field', e[:field]]] << "#{path}.errors[#{i}].field" }
          end
          if value[:popover_target] && !value[:disabled] && !value[:loading]
            @paths[['popovertarget', value[:popover_target]]] << "#{path}.popover_target"
          end
          index_menu_items(value, path)
          if value[:ui] == 'conditional' && value.key?(:equals)
            # Keyed as the parsed attribute reads: HTML normalizes line breaks.
            @paths[['equals', value[:source], value[:equals].gsub(/\r\n?/, "\n")]] << "#{path}.equals"
          end
        end
        value.each_value { |item| index_sources(item) }
      end
    end

    # Menu items are records without a path of their own. Disabled ones render no reference.
    def index_menu_items(node, path)
      groups = case node[:ui]
               when 'dropdown_menu', 'context_menu' then [[path, node[:items]]]
               when 'menubar' then node[:menus].each_with_index.map { |menu, i| ["#{path}.menus[#{i}]", menu[:items]] }
               else []
               end
      groups.each do |prefix, items|
        items.each_with_index do |item, i|
          next if item[:disabled]
          @paths[['form', item[:form]]] << "#{prefix}.items[#{i}].form" if item[:form]
          @paths[['data-bpu-dialog', item[:dialog]]] << "#{prefix}.items[#{i}].dialog" if item[:dialog]
        end
      end
    end

    # conditional.js compares equals with the value of a radio or select option. Report only a value
    # that none of the rendered choices has; any other source can still be given one.
    def check_condition(section)
      id, expected = section['data-bpu-source'], section['data-bpu-equals']
      path = @paths[['equals', id, expected]].shift
      # A missing source may be outside this tree. A duplicate id is already reported.
      source, duplicate = @targets[id]
      return if !source || duplicate
      values = condition_choices(source)
      return if !values || values.include?(expected)
      shown = values.first(12).map(&:inspect).join(', ')
      shown += ", and #{values.size - 12} more" if values.size > 12
      issue('impossible_condition', path, id, "equals #{expected.inspect} matches no option of #{id.inspect}.",
        "Use one of the option values: #{shown}.", severity: @document ? 'error' : 'warning',
        related_path: @paths[['id', id]].first || '$')
    end

    # nil when the choices are not known to be complete. Disabled ones count: the server may select them.
    def condition_choices(source)
      # A Stimulus controller or target on the source may replace its choices.
      return if source.keys.any? { |key| key == 'data-controller' || key.match?(/\Adata-.+-target\z/) }
      if source.name == 'fieldset' && source.classes.include?('bpu-radio-group')
        values = source.css('input[type=radio]').map { |radio| radio['value'] || 'on' }
      elsif source.name == 'select'
        options = source.css('option')
        # No usable option, as in an empty native_select, means the application fills it later.
        return if options.all? { |option| option.key?('disabled') || option.parent.key?('disabled') }
        values = options.map { |option| option['value'] || option.text.split(/[\t\n\f\r ]+/).reject(&:empty?).join(' ') }
      end
      values.uniq unless !values || values.empty?
    end

    def check(el, attr, id)
      path = @paths[[attr, id]].shift
      target = @targets[id]&.first unless id.empty?
      unless target
        return issue('missing_reference', path, id, "#{attr} points to missing id #{id.inspect}.",
          'Render the target or correct its id. For a fragment, check the enclosing document.',
          severity: @document ? 'error' : 'warning')
      end
      valid = case attr
              when 'for' then el.name != 'label' || (LABELABLE.include?(target.name) && !hidden_input?(target))
              when 'list' then target.name == 'datalist'
              when 'form' then target.name == 'form'
              when 'popovertarget' then target.key?('popover')
              # Keep this in sync with the menu handoff in overlays.js.
              when 'data-bpu-dialog'
                (target.classes.include?('bpu-dialog') || target['data-bpu-overlay'] == 'alert_dialog') &&
                  target.element_children.any? { |child| child.name == 'dialog' }
              else true
              end
      return if valid
      issue('invalid_target', path, id, "#{el.name}[#{attr}] cannot target this #{target.name}.",
        attr == 'data-bpu-dialog' ? 'Use the authored id of a :dialog or :alert_dialog node.' : 'Reference a compatible element.',
        related_path: @paths[['id', id]].first || '$')
    end

    def issue(code, path, id, message, suggestion, severity: 'error', related_path: nil)
      @issues << {code: code, severity: severity, path: path || '$', id: id, message: message,
                  suggestion: suggestion, related_path: related_path}.compact
    end
  end
end
