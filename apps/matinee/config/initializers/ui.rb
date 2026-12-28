require_relative "../../lib/auditorium"

BauplanUI.register :seat_map, kind: :control,
  description: "Numbered cinema seats, with a central aisle and the screen at the front.",
  required: { seats: { list: { record: { code: :text, taken: :bool, selected: :bool } } } },
  example: { ui: :seat_map, seats: Auditorium::SEATS.map { |s|
    { code: s, taken: %w[B1 B2].include?(s), selected: s == "D3" }
  } } do |n|
  fieldset(class: "bpu-matinee", data: { bpu_fields: "false" }) do
    legend { plain "Screen" }
    div(class: "bpu-matinee-rows") do
      n[:seats].each do |seat|
        label do
          input(type: "checkbox", name: "booking[seats][]", value: seat[:code],
                disabled: seat[:taken], checked: seat[:selected])
          span { plain seat[:code] }
        end
      end
    end
  end
end
